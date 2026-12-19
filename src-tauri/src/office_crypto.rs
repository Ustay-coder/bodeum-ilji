//! 열기 암호가 걸린 엑셀 파일을 이 PC 안에서 푼다 (나이스 개인정보 파일).
//!
//! Office 2010 이후의 표준 암호화(Agile, MS-OFFCRYPTO 2.3.4.10~2.3.4.15)만 다룬다.
//! 푼 내용과 암호는 메모리에만 두고 쓰고 나면 지운다. 파일·로그에 남기지 않는다.

use std::io::{Cursor, Read};

use openssl::hash::{Hasher, MessageDigest};
use openssl::symm::{Cipher, Crypter, Mode};
use zeroize::Zeroizing;

/// 지나치게 큰 반복 횟수로 앱이 멈추지 않게 막는다 (엑셀 기본값 100,000)
const SPIN_MAX: u32 = 10_000_000;
/// 풀어 낼 최대 크기. 학교 명부로 넉넉하다.
const PACKAGE_MAX: u64 = 64 * 1024 * 1024;
const SEGMENT: usize = 4096;

const BLOCK_VERIFIER_INPUT: [u8; 8] = [0xfe, 0xa7, 0xd2, 0x76, 0x3b, 0x4b, 0x9e, 0x79];
const BLOCK_VERIFIER_VALUE: [u8; 8] = [0xd7, 0xaa, 0x0f, 0x6d, 0x30, 0x61, 0x34, 0x4e];
const BLOCK_KEY: [u8; 8] = [0x14, 0x6e, 0x0b, 0xe7, 0xab, 0xac, 0xd0, 0xd6];

#[derive(Debug, PartialEq, Eq)]
pub enum DecryptError {
    WrongPassword,
    /// 오래된 방식(엑셀 2007 등)이나 알 수 없는 암호화
    Unsupported,
    Corrupt,
}

/// OLE 복합 파일 안에 암호화된 엑셀 패키지가 들어 있는지
pub fn is_encrypted(bytes: &[u8]) -> bool {
    const OLE: [u8; 8] = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
    if !bytes.starts_with(&OLE) {
        return false;
    }
    match cfb::CompoundFile::open(Cursor::new(bytes)) {
        Ok(c) => c.is_stream("/EncryptionInfo") && c.is_stream("/EncryptedPackage"),
        Err(_) => false,
    }
}

pub fn decrypt(bytes: &[u8], password: &str) -> Result<Zeroizing<Vec<u8>>, DecryptError> {
    let mut comp = cfb::CompoundFile::open(Cursor::new(bytes)).map_err(|_| DecryptError::Corrupt)?;
    let info = read_stream(&mut comp, "/EncryptionInfo", 1024 * 1024)?;
    let package = read_stream(&mut comp, "/EncryptedPackage", PACKAGE_MAX + 8 + SEGMENT as u64)?;

    if info.len() < 8 {
        return Err(DecryptError::Corrupt);
    }
    match (info[0], info[2]) {
        // 4.4 = Agile 암호화 (엑셀 2010 이후 기본, XML 설명이 뒤따름)
        (4, 4) => {}
        // 3.2·4.2 = Standard 암호화 (엑셀 2007, LibreOffice 등)
        (2..=4, 2) => return decrypt_standard(&info, &package, password),
        _ => return Err(DecryptError::Unsupported),
    }
    let xml = std::str::from_utf8(&info[8..]).map_err(|_| DecryptError::Corrupt)?;
    let key_data = Params::from_tag(xml, "keyData")?;
    let enc_key = Params::from_tag(xml, "encryptedKey")?;

    // 암호에서 키 만들기
    let pw: Zeroizing<Vec<u8>> = Zeroizing::new(password.encode_utf16().flat_map(u16::to_le_bytes).collect());
    let mut h = Zeroizing::new(hash(enc_key.md, &[&enc_key.salt, &pw])?);
    for i in 0..enc_key.spin {
        *h = hash(enc_key.md, &[&i.to_le_bytes(), &h])?;
    }
    let derive = |block: &[u8]| -> Result<Zeroizing<Vec<u8>>, DecryptError> {
        let mut k = Zeroizing::new(hash(enc_key.md, &[&h, block])?);
        k.resize(enc_key.key_bytes, 0x36);
        Ok(k)
    };

    // 암호 확인
    let vin = aes_cbc(&derive(&BLOCK_VERIFIER_INPUT)?, &enc_key.salt, &enc_key.verifier_input)?;
    let vhash = aes_cbc(&derive(&BLOCK_VERIFIER_VALUE)?, &enc_key.salt, &enc_key.verifier_value)?;
    let want = hash(enc_key.md, &[vin.get(..enc_key.salt.len()).ok_or(DecryptError::Corrupt)?])?;
    if vhash.get(..want.len()) != Some(&want[..]) {
        return Err(DecryptError::WrongPassword);
    }

    // 패키지 키를 풀고 4096바이트씩 푼다
    let mut key = aes_cbc(&derive(&BLOCK_KEY)?, &enc_key.salt, &enc_key.key_value)?;
    key.truncate(key_data.key_bytes);
    if package.len() < 8 {
        return Err(DecryptError::Corrupt);
    }
    let size = u64::from_le_bytes(package[0..8].try_into().map_err(|_| DecryptError::Corrupt)?);
    if size > PACKAGE_MAX || size as usize > package.len() - 8 {
        return Err(DecryptError::Corrupt);
    }
    let mut out = Zeroizing::new(Vec::with_capacity(package.len()));
    for (i, chunk) in package[8..].chunks(SEGMENT).enumerate() {
        let iv = hash(key_data.md, &[&key_data.salt, &(i as u32).to_le_bytes()])?;
        let iv = iv.get(..key_data.block).ok_or(DecryptError::Corrupt)?;
        out.extend_from_slice(&aes_cbc(&key, iv, chunk)?);
        if out.len() as u64 >= size {
            break;
        }
    }
    out.truncate(size as usize);
    Ok(out)
}

/// Standard 암호화 (MS-OFFCRYPTO 2.3.4.5~2.3.4.9): AES-ECB, SHA-1, 반복 50,000번
fn decrypt_standard(info: &[u8], package: &[u8], password: &str) -> Result<Zeroizing<Vec<u8>>, DecryptError> {
    let u32_at = |i: usize| -> Result<u32, DecryptError> {
        Ok(u32::from_le_bytes(info.get(i..i + 4).ok_or(DecryptError::Corrupt)?.try_into().map_err(|_| DecryptError::Corrupt)?))
    };
    let header_size = u32_at(8)? as usize;
    let h = 12; // EncryptionHeader 시작
    let alg_id = u32_at(h + 8)?;
    let key_bits = u32_at(h + 16)?;
    // 0x660E·0x660F·0x6610 = AES-128·192·256
    if !matches!(alg_id, 0x660E..=0x6610) || !matches!(key_bits, 128 | 192 | 256) {
        return Err(DecryptError::Unsupported);
    }
    let v = h + header_size; // EncryptionVerifier 시작
    let salt_size = u32_at(v)? as usize;
    let salt = info.get(v + 4..v + 4 + salt_size).ok_or(DecryptError::Corrupt)?;
    let enc_verifier = info.get(v + 4 + salt_size..v + 20 + salt_size).ok_or(DecryptError::Corrupt)?;
    let enc_hash = info.get(v + 24 + salt_size..v + 56 + salt_size).ok_or(DecryptError::Corrupt)?;

    let sha1 = MessageDigest::sha1();
    let pw: Zeroizing<Vec<u8>> = Zeroizing::new(password.encode_utf16().flat_map(u16::to_le_bytes).collect());
    let mut hh = Zeroizing::new(hash(sha1, &[salt, &pw])?);
    for i in 0..50_000u32 {
        *hh = hash(sha1, &[&i.to_le_bytes(), &hh])?;
    }
    let fin = Zeroizing::new(hash(sha1, &[&hh, &0u32.to_le_bytes()])?);
    let xor = |c: u8| -> Vec<u8> {
        let mut b = vec![c; 64];
        for (x, f) in b.iter_mut().zip(fin.iter()) {
            *x ^= f;
        }
        b
    };
    let mut key = Zeroizing::new(hash(sha1, &[&xor(0x36)])?);
    key.extend_from_slice(&hash(sha1, &[&xor(0x5c)])?);
    key.truncate(key_bits as usize / 8);

    let verifier = aes_ecb(&key, enc_verifier)?;
    let vhash = aes_ecb(&key, enc_hash)?;
    if vhash.get(..20) != Some(&hash(sha1, &[&verifier])?[..]) {
        return Err(DecryptError::WrongPassword);
    }
    if package.len() < 8 {
        return Err(DecryptError::Corrupt);
    }
    let size = u64::from_le_bytes(package[0..8].try_into().map_err(|_| DecryptError::Corrupt)?);
    let body = &package[8..package.len() - (package.len() - 8) % 16];
    if size > PACKAGE_MAX || size as usize > body.len() {
        return Err(DecryptError::Corrupt);
    }
    let mut out = aes_ecb(&key, body)?;
    out.truncate(size as usize);
    Ok(out)
}

fn read_stream(comp: &mut cfb::CompoundFile<Cursor<&[u8]>>, path: &str, max: u64) -> Result<Vec<u8>, DecryptError> {
    let s = comp.open_stream(path).map_err(|_| DecryptError::Corrupt)?;
    if s.len() > max {
        return Err(DecryptError::Corrupt);
    }
    let mut v = Vec::with_capacity(s.len() as usize);
    s.take(max).read_to_end(&mut v).map_err(|_| DecryptError::Corrupt)?;
    Ok(v)
}

/// keyData 또는 암호용 encryptedKey 요소의 값
struct Params {
    md: MessageDigest,
    salt: Vec<u8>,
    block: usize,
    key_bytes: usize,
    spin: u32,
    verifier_input: Vec<u8>,
    verifier_value: Vec<u8>,
    key_value: Vec<u8>,
}

impl Params {
    /// `<keyData .../>` 또는 `<p:encryptedKey .../>`의 속성을 읽는다
    fn from_tag(xml: &str, name: &str) -> Result<Self, DecryptError> {
        let start = xml
            .match_indices(name)
            .map(|(i, _)| i)
            .find(|&i| {
                let before = xml[..i].chars().last();
                let after = xml[i + name.len()..].chars().next();
                matches!(before, Some('<' | ':')) && matches!(after, Some(' ' | '\t' | '\r' | '\n'))
            })
            .ok_or(DecryptError::Unsupported)?;
        let end = xml[start..].find('>').ok_or(DecryptError::Corrupt)? + start;
        let tag = &xml[start..end];
        let attr = |k: &str| -> Option<&str> {
            let pat = format!(" {k}=\"");
            let i = tag.find(&pat)? + pat.len();
            let j = tag[i..].find('"')? + i;
            Some(&tag[i..j])
        };
        let num = |k: &str| attr(k).and_then(|v| v.parse::<u32>().ok());
        let b64 = |k: &str| attr(k).map(decode_b64).transpose().map(Option::unwrap_or_default);

        if attr("cipherAlgorithm") != Some("AES") || attr("cipherChaining") != Some("ChainingModeCBC") {
            return Err(DecryptError::Unsupported);
        }
        let md = match attr("hashAlgorithm") {
            Some("SHA1") => MessageDigest::sha1(),
            Some("SHA256") => MessageDigest::sha256(),
            Some("SHA384") => MessageDigest::sha384(),
            Some("SHA512") => MessageDigest::sha512(),
            _ => return Err(DecryptError::Unsupported),
        };
        let key_bits = num("keyBits").ok_or(DecryptError::Corrupt)?;
        if !matches!(key_bits, 128 | 192 | 256) {
            return Err(DecryptError::Unsupported);
        }
        let spin = num("spinCount").unwrap_or(0);
        if spin > SPIN_MAX {
            return Err(DecryptError::Unsupported);
        }
        Ok(Params {
            md,
            salt: b64("saltValue")?,
            block: num("blockSize").unwrap_or(16) as usize,
            key_bytes: key_bits as usize / 8,
            spin,
            verifier_input: b64("encryptedVerifierHashInput")?,
            verifier_value: b64("encryptedVerifierHashValue")?,
            key_value: b64("encryptedKeyValue")?,
        })
    }
}

fn hash(md: MessageDigest, parts: &[&[u8]]) -> Result<Vec<u8>, DecryptError> {
    let mut h = Hasher::new(md).map_err(|_| DecryptError::Corrupt)?;
    for p in parts {
        h.update(p).map_err(|_| DecryptError::Corrupt)?;
    }
    Ok(h.finish().map_err(|_| DecryptError::Corrupt)?.to_vec())
}

fn aes_cbc(key: &[u8], iv: &[u8], data: &[u8]) -> Result<Zeroizing<Vec<u8>>, DecryptError> {
    let cipher = match key.len() {
        16 => Cipher::aes_128_cbc(),
        24 => Cipher::aes_192_cbc(),
        32 => Cipher::aes_256_cbc(),
        _ => return Err(DecryptError::Corrupt),
    };
    if iv.len() < 16 || data.len() % 16 != 0 {
        return Err(DecryptError::Corrupt);
    }
    let mut c = Crypter::new(cipher, Mode::Decrypt, key, Some(&iv[..16])).map_err(|_| DecryptError::Corrupt)?;
    c.pad(false);
    let mut out = Zeroizing::new(vec![0u8; data.len() + 16]);
    let mut n = c.update(data, &mut out).map_err(|_| DecryptError::Corrupt)?;
    n += c.finalize(&mut out[n..]).map_err(|_| DecryptError::Corrupt)?;
    out.truncate(n);
    Ok(out)
}

fn aes_ecb(key: &[u8], data: &[u8]) -> Result<Zeroizing<Vec<u8>>, DecryptError> {
    let cipher = match key.len() {
        16 => Cipher::aes_128_ecb(),
        24 => Cipher::aes_192_ecb(),
        32 => Cipher::aes_256_ecb(),
        _ => return Err(DecryptError::Corrupt),
    };
    if data.len() % 16 != 0 {
        return Err(DecryptError::Corrupt);
    }
    let mut c = Crypter::new(cipher, Mode::Decrypt, key, None).map_err(|_| DecryptError::Corrupt)?;
    c.pad(false);
    let mut out = Zeroizing::new(vec![0u8; data.len() + 16]);
    let mut n = c.update(data, &mut out).map_err(|_| DecryptError::Corrupt)?;
    n += c.finalize(&mut out[n..]).map_err(|_| DecryptError::Corrupt)?;
    out.truncate(n);
    Ok(out)
}

fn decode_b64(s: &str) -> Result<Vec<u8>, DecryptError> {
    openssl::base64::decode_block(s).map_err(|_| DecryptError::Corrupt)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// LibreOffice로 만든 가상 학생 명부 (열기 암호 "가상암호1234", AES-256·SHA-512)
    const FIXTURE: &[u8] = include_bytes!("../tests/fixtures/encrypted_roster.xlsx");
    const FIXTURE_PW: &str = "가상암호1234";

    #[test]
    fn detects_encrypted_files() {
        assert!(is_encrypted(FIXTURE));
        assert!(!is_encrypted(b"PK\x03\x04 plain xlsx"));
        assert!(!is_encrypted(b""));
    }

    #[test]
    fn opens_with_right_password() {
        let plain = decrypt(FIXTURE, FIXTURE_PW).unwrap();
        assert!(plain.starts_with(b"PK\x03\x04"), "풀린 내용은 xlsx(zip)여야 함");
    }

    #[test]
    fn rejects_wrong_password() {
        assert_eq!(decrypt(FIXTURE, "틀린암호").unwrap_err(), DecryptError::WrongPassword);
        assert_eq!(decrypt(FIXTURE, "").unwrap_err(), DecryptError::WrongPassword);
    }

    #[test]
    fn garbage_is_not_a_crash() {
        assert_eq!(decrypt(b"not ole", "x").unwrap_err(), DecryptError::Corrupt);
    }
}

/// 시험용 Agile 암호 파일 만들기. LibreOffice로 열어 확인한 뒤 tests/fixtures에 넣는다.
/// FX_SRC=LibreOffice가 만든 암호 파일(틀로 씀) FX_PLAIN=암호 없는 xlsx FX_OUT=결과
/// cargo test --lib office_crypto::make_fixture -- --ignored
#[cfg(test)]
mod make {
    use super::*;
    use openssl::symm::encrypt;
    use std::io::Write;

    fn b64(b: &[u8]) -> String {
        openssl::base64::encode_block(b)
    }
    fn sha512(parts: &[&[u8]]) -> Vec<u8> {
        hash(MessageDigest::sha512(), parts).unwrap()
    }
    fn enc(key: &[u8], iv: &[u8], data: &[u8]) -> Vec<u8> {
        let mut c = Crypter::new(Cipher::aes_256_cbc(), Mode::Encrypt, key, Some(&iv[..16])).unwrap();
        c.pad(false);
        let mut out = vec![0u8; data.len() + 16];
        let n = c.update(data, &mut out).unwrap();
        out.truncate(n);
        out
    }
    fn rnd(n: usize) -> Vec<u8> {
        let mut v = vec![0u8; n];
        openssl::rand::rand_bytes(&mut v).unwrap();
        v
    }

    #[test]
    #[ignore]
    fn make_fixture() {
        let _ = encrypt;
        let src = std::fs::read(std::env::var("FX_SRC").unwrap()).unwrap();
        let plain = std::fs::read(std::env::var("FX_PLAIN").unwrap()).unwrap();
        let pw: Vec<u8> = std::env::var("FX_PW").unwrap().encode_utf16().flat_map(u16::to_le_bytes).collect();

        let key = rnd(32);
        let key_salt = rnd(16);
        let pw_salt = rnd(16);
        // 패키지
        let mut pkg = (plain.len() as u64).to_le_bytes().to_vec();
        for (i, chunk) in plain.chunks(SEGMENT).enumerate() {
            let mut c = chunk.to_vec();
            c.resize(c.len().div_ceil(16) * 16, 0);
            let iv = sha512(&[&key_salt, &(i as u32).to_le_bytes()]);
            pkg.extend(enc(&key, &iv, &c));
        }
        // 암호 키
        let mut h = sha512(&[&pw_salt, &pw]);
        for i in 0..100_000u32 {
            h = sha512(&[&i.to_le_bytes(), &h]);
        }
        let dk = |b: &[u8]| sha512(&[&h, b])[..32].to_vec();
        let vin = rnd(16);
        let e_vin = enc(&dk(&BLOCK_VERIFIER_INPUT), &pw_salt, &vin);
        let e_vh = enc(&dk(&BLOCK_VERIFIER_VALUE), &pw_salt, &sha512(&[&vin]));
        let e_key = enc(&dk(&BLOCK_KEY), &pw_salt, &key);
        // 무결성 HMAC
        let hmac_key = rnd(64);
        let iv1 = sha512(&[&key_salt, &[0x5f, 0xb2, 0xad, 0x01, 0x0c, 0xb9, 0xe1, 0xf6]]);
        let iv2 = sha512(&[&key_salt, &[0xa0, 0x67, 0x7f, 0x02, 0xb2, 0x2c, 0x84, 0x33]]);
        let pkey = openssl::pkey::PKey::hmac(&hmac_key).unwrap();
        let mut signer = openssl::sign::Signer::new(MessageDigest::sha512(), &pkey).unwrap();
        signer.update(&pkg).unwrap();
        let hmac = signer.sign_to_vec().unwrap();
        let e_hk = enc(&key, &iv1, &hmac_key);
        let e_hv = enc(&key, &iv2, &hmac);

        let xml = format!(
            r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<encryption xmlns="http://schemas.microsoft.com/office/2006/encryption" xmlns:p="http://schemas.microsoft.com/office/2006/keyEncryptor/password" xmlns:c="http://schemas.microsoft.com/office/2006/keyEncryptor/certificate"><keyData saltSize="16" blockSize="16" keyBits="256" hashSize="64" cipherAlgorithm="AES" cipherChaining="ChainingModeCBC" hashAlgorithm="SHA512" saltValue="{}"/><dataIntegrity encryptedHmacKey="{}" encryptedHmacValue="{}"/><keyEncryptors><keyEncryptor uri="http://schemas.microsoft.com/office/2006/keyEncryptor/password"><p:encryptedKey spinCount="100000" saltSize="16" blockSize="16" keyBits="256" hashSize="64" cipherAlgorithm="AES" cipherChaining="ChainingModeCBC" hashAlgorithm="SHA512" saltValue="{}" encryptedVerifierHashInput="{}" encryptedVerifierHashValue="{}" encryptedKeyValue="{}"/></keyEncryptor></keyEncryptors></encryption>"#,
            b64(&key_salt), b64(&e_hk), b64(&e_hv), b64(&pw_salt), b64(&e_vin), b64(&e_vh), b64(&e_key)
        );
        let mut info = vec![4, 0, 4, 0, 0x40, 0, 0, 0];
        info.extend(xml.as_bytes());

        // LibreOffice 파일의 DataSpaces 등을 그대로 옮기고 두 스트림만 바꾼다
        let mut from = cfb::CompoundFile::open(Cursor::new(&src[..])).unwrap();
        let entries: Vec<(String, bool)> =
            from.walk().map(|e| (e.path().to_string_lossy().into_owned(), e.is_storage())).collect();
        let out_path = std::env::var("FX_OUT").unwrap();
        let mut to = cfb::CompoundFile::create_with_version(cfb::Version::V3, std::fs::File::create(&out_path).unwrap()).unwrap();
        for (path, is_storage) in entries {
            if path == "/" {
                continue;
            }
            if is_storage {
                to.create_storage(&path).unwrap();
                continue;
            }
            let data = match path.as_str() {
                "/EncryptionInfo" => info.clone(),
                "/EncryptedPackage" => pkg.clone(),
                _ => {
                    let mut v = Vec::new();
                    from.open_stream(&path).unwrap().read_to_end(&mut v).unwrap();
                    v
                }
            };
            to.create_stream(&path).unwrap().write_all(&data).unwrap();
        }
        to.flush().unwrap();
    }
}
