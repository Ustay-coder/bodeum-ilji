//! 데이터 폴더의 암호화 DB와 키 파일 관리 (Tech Spec E 데이터 보호 계약).
//!
//! 폴더: `%LOCALAPPDATA%\<앱 ID>\`
//! - `counseling.db` : SQLCipher 암호화 DB
//! - `db.key`        : DPAPI로 감싼 DB 키
//!
//! 원칙: 이미 있는 파일은 절대 덮어쓰거나 지우지 않는다. 한쪽만 있으면 멈추고 알린다.

use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};

use rusqlite::Connection;

use crate::db::open_encrypted;
use crate::error::OpenError;
use crate::schema::migrate;
use crate::secure::{KEY_LEN, KeyWrap, generate_key};

pub const DB_FILE: &str = "counseling.db";
pub const KEY_FILE: &str = "db.key";

pub struct Paths {
    pub db: PathBuf,
    pub key: PathBuf,
}

pub fn paths(dir: &Path) -> Paths {
    Paths {
        db: dir.join(DB_FILE),
        key: dir.join(KEY_FILE),
    }
}

/// 처음이면 키와 DB를 만들고, 아니면 키를 풀어 DB를 연다.
pub fn open_or_create(dir: &Path, wrap: &dyn KeyWrap) -> Result<Connection, OpenError> {
    let p = paths(dir);
    match (p.db.exists(), p.key.exists()) {
        (false, false) => create(dir, &p, wrap),
        (true, false) => Err(OpenError::KeyMissing),
        (false, true) => Err(OpenError::DbMissing),
        (true, true) => open_existing(&p, wrap),
    }
}

/// 이미 열려 있는 기록에 연결을 하나 더 연다 (자동 백업이 화면을 막지 않고 읽을 때). 새로 만들지 않는다.
pub fn open_another(dir: &Path, wrap: &dyn KeyWrap) -> Result<Connection, OpenError> {
    open_existing(&paths(dir), wrap)
}

fn open_existing(p: &Paths, wrap: &dyn KeyWrap) -> Result<Connection, OpenError> {
    let blob = fs::read(&p.key).map_err(|_| OpenError::Storage)?;
    let raw = wrap.unwrap(&blob)?;
    let key: &[u8; KEY_LEN] = raw
        .as_slice()
        .try_into()
        .map_err(|_| OpenError::DbUnreadable)?;
    let mut conn = open_encrypted(&p.db, key, false)?;
    migrate(&mut conn)?;
    Ok(conn)
}

fn create(dir: &Path, p: &Paths, wrap: &dyn KeyWrap) -> Result<Connection, OpenError> {
    fs::create_dir_all(dir).map_err(|_| OpenError::Storage)?;
    let key = generate_key()?;
    let blob = wrap.wrap(&key[..])?;

    // 키를 임시 파일에 먼저 쓰고, DB를 만든 뒤에 제 이름으로 옮긴다.
    // 중간에 실패하면 이번에 만든 것만 지워 다음 실행이 처음부터 다시 하게 한다.
    let tmp = dir.join(format!("{KEY_FILE}.tmp"));
    let result = (|| {
        write_synced(&tmp, &blob)?;
        let mut conn = open_encrypted(&p.db, &key, true)?;
        migrate(&mut conn)?;
        fs::rename(&tmp, &p.key).map_err(|_| OpenError::Storage)?;
        Ok(conn)
    })();
    if result.is_err() {
        let _ = fs::remove_file(&tmp);
        if !p.key.exists() {
            for f in [p.db.clone(), wal(&p.db, "-wal"), wal(&p.db, "-shm")] {
                let _ = fs::remove_file(f);
            }
        }
    }
    result
}

fn wal(db: &Path, suffix: &str) -> PathBuf {
    let mut s = db.as_os_str().to_owned();
    s.push(suffix);
    PathBuf::from(s)
}

pub(crate) fn write_synced(path: &Path, bytes: &[u8]) -> Result<(), OpenError> {
    let mut f = fs::File::create(path).map_err(|_| OpenError::Storage)?;
    f.write_all(bytes).map_err(|_| OpenError::Storage)?;
    f.sync_all().map_err(|_| OpenError::Storage)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::cipher_version;
    use zeroize::Zeroizing;

    /// 테스트용 감싸기: 뒤집고 표시를 붙인다. 표시가 없으면 "다른 계정"으로 본다.
    struct FakeWrap;
    impl KeyWrap for FakeWrap {
        fn wrap(&self, plain: &[u8]) -> Result<Vec<u8>, OpenError> {
            let mut v: Vec<u8> = plain.iter().rev().map(|b| b ^ 0x5A).collect();
            v.extend_from_slice(b"FAKE");
            Ok(v)
        }
        fn unwrap(&self, blob: &[u8]) -> Result<Zeroizing<Vec<u8>>, OpenError> {
            let body = blob
                .strip_suffix(b"FAKE")
                .ok_or(OpenError::DbOtherAccount)?;
            Ok(Zeroizing::new(
                body.iter().rev().map(|b| b ^ 0x5A).collect(),
            ))
        }
    }

    /// 다른 Windows 계정처럼 항상 풀지 못하는 감싸기.
    struct OtherAccount;
    impl KeyWrap for OtherAccount {
        fn wrap(&self, _: &[u8]) -> Result<Vec<u8>, OpenError> {
            unreachable!()
        }
        fn unwrap(&self, _: &[u8]) -> Result<Zeroizing<Vec<u8>>, OpenError> {
            Err(OpenError::DbOtherAccount)
        }
    }

    const MARKER: &str = "가상학생테스트표식-보듬";

    fn write_marker(conn: &Connection) {
        conn.execute(
            "INSERT INTO app_setting (key, value) VALUES ('marker', ?1)",
            [MARKER],
        )
        .unwrap();
    }

    fn file_bytes_without_marker(dir: &Path) {
        let p = paths(dir);
        for f in [p.db.clone(), wal(&p.db, "-wal")] {
            if let Ok(bytes) = fs::read(&f) {
                assert!(
                    !bytes.windows(MARKER.len()).any(|w| w == MARKER.as_bytes()),
                    "{f:?}에 평문이 보이면 안 됨"
                );
                assert!(
                    !bytes.starts_with(b"SQLite format 3"),
                    "{f:?}가 일반 SQLite 형식이면 안 됨"
                );
            }
        }
    }

    #[test]
    fn creates_then_reopens_with_the_same_key() {
        let dir = tempfile::tempdir().unwrap();
        {
            let conn = open_or_create(dir.path(), &FakeWrap).unwrap();
            assert!(
                cipher_version(&conn).is_some_and(|v| !v.is_empty()),
                "SQLCipher가 켜져 있어야 함"
            );
            write_marker(&conn);
        }
        let p = paths(dir.path());
        assert!(p.db.exists() && p.key.exists());
        assert!(!dir.path().join("db.key.tmp").exists());

        let conn = open_or_create(dir.path(), &FakeWrap).unwrap();
        let v: String = conn
            .query_row(
                "SELECT value FROM app_setting WHERE key = 'marker'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(v, MARKER);
        assert_eq!(
            crate::schema::user_version(&conn).unwrap(),
            crate::schema::LATEST_VERSION
        );
    }

    #[test]
    fn files_on_disk_show_no_plain_text() {
        let dir = tempfile::tempdir().unwrap();
        {
            let conn = open_or_create(dir.path(), &FakeWrap).unwrap();
            write_marker(&conn);
            conn.execute_batch("PRAGMA wal_checkpoint(TRUNCATE);")
                .unwrap();
        }
        file_bytes_without_marker(dir.path());
    }

    #[test]
    fn key_file_does_not_hold_the_plain_key() {
        // 실제 DPAPI는 Windows 테스트에서 따로 본다. 여기서는 키 파일이 감싼 값인지만 본다.
        let dir = tempfile::tempdir().unwrap();
        drop(open_or_create(dir.path(), &FakeWrap).unwrap());
        let blob = fs::read(paths(dir.path()).key).unwrap();
        assert!(blob.ends_with(b"FAKE"));
    }

    #[test]
    fn plain_sqlite_cannot_read_it() {
        let dir = tempfile::tempdir().unwrap();
        {
            let conn = open_or_create(dir.path(), &FakeWrap).unwrap();
            write_marker(&conn);
        }
        // 키 없이 열기: 일반 SQLite 도구로 여는 것과 같다 (AC-05)
        let conn = Connection::open(paths(dir.path()).db).unwrap();
        assert!(
            conn.query_row("SELECT count(*) FROM sqlite_master", [], |r| r
                .get::<_, i64>(0))
                .is_err()
        );
    }

    #[test]
    fn wrong_key_is_unreadable() {
        let dir = tempfile::tempdir().unwrap();
        drop(open_or_create(dir.path(), &FakeWrap).unwrap());
        let wrong = [7u8; KEY_LEN];
        let err = open_encrypted(&paths(dir.path()).db, &wrong, false).unwrap_err();
        assert_eq!(err, OpenError::DbUnreadable);
    }

    #[test]
    fn other_account_stops_and_leaves_files_untouched() {
        let dir = tempfile::tempdir().unwrap();
        {
            let conn = open_or_create(dir.path(), &FakeWrap).unwrap();
            write_marker(&conn);
        }
        let p = paths(dir.path());
        let before = (fs::read(&p.db).unwrap(), fs::read(&p.key).unwrap());
        assert_eq!(
            open_or_create(dir.path(), &OtherAccount).unwrap_err(),
            OpenError::DbOtherAccount
        );
        assert_eq!(
            before,
            (fs::read(&p.db).unwrap(), fs::read(&p.key).unwrap())
        );
    }

    #[test]
    fn missing_key_file_stops_without_recreating() {
        let dir = tempfile::tempdir().unwrap();
        drop(open_or_create(dir.path(), &FakeWrap).unwrap());
        let p = paths(dir.path());
        fs::remove_file(&p.key).unwrap();
        let before = fs::read(&p.db).unwrap();
        assert_eq!(
            open_or_create(dir.path(), &FakeWrap).unwrap_err(),
            OpenError::KeyMissing
        );
        assert!(!p.key.exists());
        assert_eq!(before, fs::read(&p.db).unwrap());
    }

    #[test]
    fn missing_db_file_stops_without_recreating() {
        let dir = tempfile::tempdir().unwrap();
        drop(open_or_create(dir.path(), &FakeWrap).unwrap());
        let p = paths(dir.path());
        fs::remove_file(&p.db).unwrap();
        let _ = fs::remove_file(wal(&p.db, "-wal"));
        let _ = fs::remove_file(wal(&p.db, "-shm"));
        assert_eq!(
            open_or_create(dir.path(), &FakeWrap).unwrap_err(),
            OpenError::DbMissing
        );
        assert!(!p.db.exists());
    }

    #[test]
    fn damaged_key_file_is_unreadable() {
        let dir = tempfile::tempdir().unwrap();
        drop(open_or_create(dir.path(), &FakeWrap).unwrap());
        let p = paths(dir.path());
        fs::write(&p.key, b"shortFAKE").unwrap();
        assert_eq!(
            open_or_create(dir.path(), &FakeWrap).unwrap_err(),
            OpenError::DbUnreadable
        );
    }
}
