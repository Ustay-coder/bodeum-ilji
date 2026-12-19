//! SQLCipher 암호화 DB 열기 (Tech Spec T2, T5).

use std::path::Path;

use rusqlite::{Connection, OpenFlags};
use zeroize::Zeroizing;

use crate::error::OpenError;
use crate::secure::KEY_LEN;

/// 암호화 DB를 연다. `create`가 false면 파일이 없을 때 새로 만들지 않는다.
///
/// 키가 맞는지는 `sqlite_master`를 읽어 확인한다. 틀리면 `DbUnreadable`.
pub fn open_encrypted(
    path: &Path,
    key: &[u8; KEY_LEN],
    create: bool,
) -> Result<Connection, OpenError> {
    let mut flags = OpenFlags::SQLITE_OPEN_READ_WRITE | OpenFlags::SQLITE_OPEN_NO_MUTEX;
    if create {
        flags |= OpenFlags::SQLITE_OPEN_CREATE;
    }
    let conn = Connection::open_with_flags(path, flags).map_err(|_| OpenError::Storage)?;

    // raw key를 hex로 넘긴다. 문자열도 쓰고 나면 지운다.
    let pragma = Zeroizing::new(format!("PRAGMA key = \"x'{}'\";", hex::encode(key)));
    conn.execute_batch(&pragma)
        .map_err(|_| OpenError::DbUnreadable)?;
    drop(pragma);

    conn.query_row("SELECT count(*) FROM sqlite_master", [], |r| {
        r.get::<_, i64>(0)
    })
    .map_err(|_| OpenError::DbUnreadable)?;

    let mode: String = conn
        .query_row("PRAGMA journal_mode = WAL", [], |r| r.get(0))
        .map_err(|_| OpenError::Storage)?;
    if !mode.eq_ignore_ascii_case("wal") {
        return Err(OpenError::Storage);
    }
    conn.execute_batch("PRAGMA synchronous = FULL; PRAGMA foreign_keys = ON;")
        .map_err(|_| OpenError::Storage)?;
    Ok(conn)
}

/// SQLCipher가 실제로 켜져 있는지 확인한다. 일반 SQLite로 빌드되면 빈 값.
pub fn cipher_version(conn: &Connection) -> Option<String> {
    conn.query_row("PRAGMA cipher_version", [], |r| r.get::<_, String>(0))
        .ok()
}
