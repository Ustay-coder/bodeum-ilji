//! DB 키 만들기와 Windows DPAPI 보호 (Tech Spec T2, T3, E).
//!
//! 키는 OS 난수 32바이트이고, 평문 키는 메모리에서만 쓰고 바로 지운다(zeroize).
//! 파일에는 DPAPI로 감싼 값만 저장한다.

use zeroize::Zeroizing;

use crate::error::OpenError;

pub const KEY_LEN: usize = 32;

/// 메모리에서 벗어날 때 0으로 지워지는 DB 키.
pub type DbKey = Zeroizing<[u8; KEY_LEN]>;

/// DPAPI 추가 엔트로피. 같은 계정의 다른 앱이 감싼 값과 섞이지 않게 한다.
const ENTROPY: &[u8] = b"bodeum-ilji/db-key/v1";

/// OS 난수로 새 DB 키를 만든다.
pub fn generate_key() -> Result<DbKey, OpenError> {
    let mut key = Zeroizing::new([0u8; KEY_LEN]);
    getrandom::fill(&mut key[..]).map_err(|_| OpenError::Storage)?;
    Ok(key)
}

/// 키를 감싸고 푸는 방법. 실제 앱은 DPAPI, 테스트는 가짜 구현을 쓴다.
pub trait KeyWrap {
    fn wrap(&self, plain: &[u8]) -> Result<Vec<u8>, OpenError>;
    fn unwrap(&self, blob: &[u8]) -> Result<Zeroizing<Vec<u8>>, OpenError>;
}

/// 현재 Windows 사용자에 묶는 DPAPI.
pub struct Dpapi;

#[cfg(windows)]
impl KeyWrap for Dpapi {
    fn wrap(&self, plain: &[u8]) -> Result<Vec<u8>, OpenError> {
        dpapi::protect(plain, ENTROPY).ok_or(OpenError::Storage)
    }

    fn unwrap(&self, blob: &[u8]) -> Result<Zeroizing<Vec<u8>>, OpenError> {
        dpapi::unprotect(blob, ENTROPY).ok_or(OpenError::DbOtherAccount)
    }
}

#[cfg(not(windows))]
impl KeyWrap for Dpapi {
    fn wrap(&self, _plain: &[u8]) -> Result<Vec<u8>, OpenError> {
        let _ = ENTROPY;
        Err(OpenError::Unsupported)
    }

    fn unwrap(&self, _blob: &[u8]) -> Result<Zeroizing<Vec<u8>>, OpenError> {
        Err(OpenError::Unsupported)
    }
}

#[cfg(windows)]
mod dpapi {
    use std::ptr;

    use windows_sys::Win32::Foundation::LocalFree;
    use windows_sys::Win32::Security::Cryptography::{
        CRYPT_INTEGER_BLOB, CRYPTPROTECT_UI_FORBIDDEN, CryptProtectData, CryptUnprotectData,
    };
    use zeroize::Zeroizing;

    fn blob_of(data: &[u8]) -> CRYPT_INTEGER_BLOB {
        CRYPT_INTEGER_BLOB {
            cbData: data.len() as u32,
            pbData: data.as_ptr() as *mut u8,
        }
    }

    /// DPAPI가 LocalAlloc으로 준 버퍼를 복사하고 지운 뒤 돌려준다.
    unsafe fn take(out: CRYPT_INTEGER_BLOB) -> Zeroizing<Vec<u8>> {
        let len = out.cbData as usize;
        let copy = Zeroizing::new(unsafe { std::slice::from_raw_parts(out.pbData, len) }.to_vec());
        unsafe {
            ptr::write_bytes(out.pbData, 0, len);
            LocalFree(out.pbData as _);
        }
        copy
    }

    pub fn protect(plain: &[u8], entropy: &[u8]) -> Option<Vec<u8>> {
        let input = blob_of(plain);
        let extra = blob_of(entropy);
        let mut out = CRYPT_INTEGER_BLOB {
            cbData: 0,
            pbData: ptr::null_mut(),
        };
        let ok = unsafe {
            CryptProtectData(
                &input,
                ptr::null(),
                &extra,
                ptr::null(),
                ptr::null(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut out,
            )
        };
        if ok == 0 || out.pbData.is_null() {
            return None;
        }
        Some(unsafe { take(out) }.to_vec())
    }

    pub fn unprotect(blob: &[u8], entropy: &[u8]) -> Option<Zeroizing<Vec<u8>>> {
        let input = blob_of(blob);
        let extra = blob_of(entropy);
        let mut out = CRYPT_INTEGER_BLOB {
            cbData: 0,
            pbData: ptr::null_mut(),
        };
        let ok = unsafe {
            CryptUnprotectData(
                &input,
                ptr::null_mut(),
                &extra,
                ptr::null(),
                ptr::null(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut out,
            )
        };
        if ok == 0 || out.pbData.is_null() {
            return None;
        }
        Some(unsafe { take(out) })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn generated_keys_are_random_and_full_length() {
        let a = generate_key().unwrap();
        let b = generate_key().unwrap();
        assert_eq!(a.len(), KEY_LEN);
        assert_ne!(*a, *b);
        assert_ne!(*a, [0u8; KEY_LEN]);
    }

    #[cfg(windows)]
    #[test]
    fn dpapi_round_trip_hides_the_key() {
        let key = generate_key().unwrap();
        let blob = Dpapi.wrap(&key[..]).unwrap();
        assert!(
            !blob.windows(KEY_LEN).any(|w| w == &key[..]),
            "감싼 값에 평문 키가 보이면 안 됨"
        );
        let back = Dpapi.unwrap(&blob).unwrap();
        assert_eq!(&back[..], &key[..]);
    }

    #[cfg(windows)]
    #[test]
    fn dpapi_rejects_tampered_blob_as_other_account() {
        let key = generate_key().unwrap();
        let mut blob = Dpapi.wrap(&key[..]).unwrap();
        let last = blob.len() - 1;
        blob[last] ^= 0xFF;
        assert_eq!(Dpapi.unwrap(&blob).unwrap_err(), OpenError::DbOtherAccount);
    }

    #[cfg(windows)]
    #[test]
    fn dpapi_needs_the_same_entropy() {
        let key = generate_key().unwrap();
        let blob = dpapi::protect(&key[..], b"another-app").unwrap();
        assert!(Dpapi.unwrap(&blob).is_err());
    }
}
