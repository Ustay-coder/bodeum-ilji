//! 자료 백업·복원 (PRD v0.4 FR-F, UI-11). 설정 › 자료 백업에서 하고, 처음 화면에서도 복원할 수 있다.
//!
//! 백업 파일(.bdm)은 DB 전체를 SQLCipher로 내보낸 것이다. 비밀번호는 받지 않는다(12-19, 12-23 김지안
//! "당장은 필요 없을 것 같아"). 그래서 아래 BACKUP_KEY는 비밀이 아니다. 엑셀이나 일반 DB 도구로
//! 바로 열리지 않게 할 뿐이고, 파일을 가진 사람은 보듬일지로 열 수 있다. 화면에서도 그렇게 알리고
//! "USB는 잠글 수 있는 곳에 보관"을 안내한다. 다른 PC에서도 복원되어야 해서 DPAPI 키는 쓰지 않는다.
//!
//! 복원은 지금 DB를 바로 덮어쓰지 않는다. 지금 기록을 데이터 폴더에 .bdm으로 한 번 더 백업하고,
//! 백업 파일을 앱 키로 새 DB 파일에 옮긴 뒤 파일을 바꿔 끼운다. 바꾸기 전 DB 파일도 지우지 않고 남긴다.

use std::fs;
use std::path::{Path, PathBuf};

use rusqlite::{Connection, OpenFlags};
use serde::{Deserialize, Serialize};

use crate::app_error::{AppError, AppResult};
use crate::auto_backup;
use crate::db::open_encrypted;
use crate::error::OpenError;
use crate::schema::{LATEST_VERSION, user_version};
use crate::secure::{KeyWrap, generate_key};
use crate::settings;
use crate::storage;

/// 백업 파일 키. 비밀이 아니다 (위 설명).
const BACKUP_KEY: &str = "x'6b9f2c0e51d84a37b2e6f09c3d1a7e58c4b0927f6e13d5a8b9c2f40e7d6a1b35'";
pub const EXT: &str = "bdm";
pub(crate) const LAST: &str = "backup_last";
const EVERY: &str = "backup_every_days";
const SNOOZE: &str = "backup_snooze_until";
pub(crate) const DAY_MS: i64 = 24 * 60 * 60 * 1000;

/// 백업 한 번의 정보. 설정 › 자료 백업의 "최근 백업"과 복원 화면에 나온다
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct BackupInfo {
    pub file_name: String,
    /// 저장한 곳 이름 ("USB 드라이브 (E:)")
    pub place: String,
    pub at: i64,
    pub records: i64,
    pub students: i64,
    pub medicines: i64,
}

/// 백업 알림 상태 (일지 목록 위 배너)
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct BackupStatus {
    pub last: Option<BackupInfo>,
    /// 3, 7, 14. 0이면 알림 끔. 기본 7
    pub every_days: i64,
    /// 배너를 보여 줄지
    pub due: bool,
    /// 마지막 백업 뒤 지난 날 (없으면 None)
    pub days_since: Option<i64>,
    /// 자동 백업을 켜 두었는지 (배너 문구가 달라진다)
    pub auto_on: bool,
}

/// 백업 창의 저장할 곳
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Place {
    /// 백업 파일을 둘 폴더
    pub dir: String,
    pub name: String,
    /// 남은 공간 (바이트)
    pub free: Option<u64>,
    pub removable: bool,
    /// 상담 기록(데이터 폴더)과 같은 디스크
    pub same_disk: bool,
}

pub fn counts(conn: &Connection, schema: &str) -> AppResult<(i64, i64, i64)> {
    let n = |t: &str, w: &str| -> AppResult<i64> {
        Ok(
            conn.query_row(&format!("SELECT count(*) FROM {schema}.{t} {w}"), [], |r| {
                r.get(0)
            })?,
        )
    };
    let meds = if has_table(conn, schema, "medicine")? {
        n("medicine", "")?
    } else {
        0
    };
    Ok((
        n("counseling_record", "WHERE deleted_at IS NULL")?,
        n("student", "")?,
        meds,
    ))
}

fn has_table(conn: &Connection, schema: &str, t: &str) -> AppResult<bool> {
    Ok(conn.query_row(
        &format!("SELECT count(*) FROM {schema}.sqlite_master WHERE type = 'table' AND name = ?1"),
        [t],
        |r| r.get::<_, i64>(0),
    )? > 0)
}

pub fn every_days(conn: &Connection) -> AppResult<i64> {
    Ok(settings::get(conn, EVERY)?
        .and_then(|v| v.parse().ok())
        .filter(|d| [0, 3, 7, 14].contains(d))
        .unwrap_or(7))
}

pub fn set_every_days(conn: &Connection, days: i64) -> AppResult<()> {
    if ![0, 3, 7, 14].contains(&days) {
        return Err(AppError::Validation {
            field: "every_days",
        });
    }
    settings::set(conn, EVERY, &days.to_string())
}

pub fn last(conn: &Connection) -> AppResult<Option<BackupInfo>> {
    Ok(settings::get(conn, LAST)?.and_then(|v| serde_json::from_str(&v).ok()))
}

/// 일지 목록 위 배너: 알림이 켜져 있고, 마지막 백업(없으면 첫 기록) 뒤 정한 날이 지났고, "나중에"로 미루지 않았을 때
pub fn status(conn: &Connection, now: i64) -> AppResult<BackupStatus> {
    let last = last(conn)?;
    let every = every_days(conn)?;
    let since = match &last {
        Some(b) => Some(b.at),
        None => conn.query_row(
            "SELECT min(created_at) FROM counseling_record WHERE deleted_at IS NULL",
            [],
            |r| r.get::<_, Option<i64>>(0),
        )?,
    };
    let snoozed = settings::get(conn, SNOOZE)?
        .and_then(|v| v.parse::<i64>().ok())
        .is_some_and(|until| now < until);
    // 자동 백업을 켰으면 그 주기가 지나고도 하루 동안 못 했을 때만 알린다. 저절로 될 일을 미리 알리지 않는다
    let auto = auto_backup::load(conn)?.filter(|a| a.on);
    let wait = auto.as_ref().map_or(every, |a| every.max(a.every_days + 1));
    let due = every > 0 && !snoozed && since.is_some_and(|t| now - t >= wait * DAY_MS);
    Ok(BackupStatus {
        days_since: last.as_ref().map(|b| (now - b.at).max(0) / DAY_MS),
        last,
        every_days: every,
        due,
        auto_on: auto.is_some(),
    })
}

/// "나중에": 다음 날 다시 알린다
pub fn snooze(conn: &Connection, now: i64) -> AppResult<()> {
    settings::set(conn, SNOOZE, &(now + DAY_MS).to_string())
}

/// 파일 이름 "보듬일지_백업_2026-12-18.bdm". 같은 이름이 있으면 "_2", "_3"을 붙인다 (덮어쓰지 않음)
pub fn file_path(dir: &Path, date: &str) -> PathBuf {
    free_path(dir, &format!("보듬일지_백업_{date}"))
}

/// 아직 없는 "<base>.bdm" 자리. 있으면 "_2", "_3"을 붙인다
pub(crate) fn free_path(dir: &Path, base: &str) -> PathBuf {
    let mut p = dir.join(format!("{base}.{EXT}"));
    let mut i = 2;
    while p.exists() {
        p = dir.join(format!("{base}_{i}.{EXT}"));
        i += 1;
    }
    p
}

fn q(path: &Path) -> AppResult<String> {
    let s = path.to_str().ok_or(AppError::FileUnreadable)?;
    Ok(format!("'{}'", s.replace('\'', "''")))
}

/// ATTACH로 새 DB를 쓸 자리에 빈 파일을 만든다. 이미 있던 기록을 연 연결(앱을 다시 켠 뒤)은 새로 만들기를 끈 채
/// 열려 있고 ATTACH도 그 설정을 따르므로, 파일이 없으면 열지 못한다.
fn touch(path: &Path) -> AppResult<()> {
    fs::File::create(path)
        .map(|_| ())
        .map_err(|_| AppError::FileUnwritable)
}

/// 지금 DB를 백업 파일로 내보낸다. 임시 파일에 다 쓴 뒤 제 이름으로 바꾼다.
pub fn write(conn: &Connection, path: &Path, place: &str, now: i64) -> AppResult<BackupInfo> {
    let file_name = path
        .file_name()
        .and_then(|n| n.to_str())
        .ok_or(AppError::FileUnreadable)?
        .to_string();
    let tmp = path.with_extension(format!("{EXT}.tmp"));
    let _ = fs::remove_file(&tmp);

    let result = (|| -> AppResult<(BackupInfo, String)> {
        touch(&tmp)?;
        conn.execute_batch(&format!(
            "ATTACH DATABASE {} AS bk KEY \"{BACKUP_KEY}\";",
            q(&tmp)?
        ))
        .map_err(|_| AppError::FileUnwritable)?;
        // 한 트랜잭션으로 읽어야 자동 백업 중에 기록을 저장해도 백업 파일은 한 시점의 내용이 된다
        let done = (|| -> AppResult<(BackupInfo, String)> {
            conn.execute_batch("BEGIN;")?;
            conn.query_row("SELECT sqlcipher_export('bk')", [], |_| Ok(()))?;
            conn.execute_batch(&format!(
                "PRAGMA bk.user_version = {};",
                user_version(conn)?
            ))?;
            let (records, students, medicines) = counts(conn, "bk")?;
            let info = BackupInfo {
                file_name,
                place: place.to_string(),
                at: now,
                records,
                students,
                medicines,
            };
            let json = serde_json::to_string(&info).map_err(|_| AppError::Storage)?;
            // 복원하면 "최근 백업"이 이 백업이 되도록 파일 안에도 적어 둔다
            conn.execute(
                "INSERT INTO bk.app_setting (key, value) VALUES (?1, ?2)
                 ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                (LAST, &json),
            )?;
            // 자동 백업 설정은 이 PC 것이라 다른 PC로 따라가지 않게 뺀다
            conn.execute(
                "DELETE FROM bk.app_setting WHERE key IN (?1, ?2)",
                [SNOOZE, auto_backup::KEY],
            )?;
            conn.execute_batch("COMMIT;")?;
            Ok((info, json))
        })();
        if done.is_err() && !conn.is_autocommit() {
            let _ = conn.execute_batch("ROLLBACK;");
        }
        conn.execute_batch("DETACH DATABASE bk;")
            .map_err(|_| AppError::FileUnwritable)?;
        done
    })();
    let (info, json) = result.map_err(|e| {
        let _ = fs::remove_file(&tmp);
        map_save(e)
    })?;
    fs::rename(&tmp, path).map_err(|_| {
        let _ = fs::remove_file(&tmp);
        AppError::FileUnwritable
    })?;
    settings::set(conn, LAST, &json)?;
    conn.execute("DELETE FROM app_setting WHERE key = ?1", [SNOOZE])?;
    Ok(info)
}

/// 복원 전에 보여 줄 백업 파일 정보. 보듬일지 백업이 아니면 FileUnreadable
pub fn inspect(path: &Path) -> AppResult<BackupInfo> {
    let c = Connection::open_with_flags(
        path,
        OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX,
    )
    .map_err(|_| AppError::FileUnreadable)?;
    c.execute_batch(&format!("PRAGMA key = \"{BACKUP_KEY}\";"))
        .map_err(|_| AppError::FileUnreadable)?;
    let ok = (|| -> AppResult<BackupInfo> {
        let v = user_version(&c)?;
        if !(1..=LATEST_VERSION).contains(&v)
            || !has_table(&c, "main", "counseling_record")?
            || !has_table(&c, "main", "student")?
        {
            return Err(AppError::FileUnreadable);
        }
        let (records, students, medicines) = counts(&c, "main")?;
        let stored: Option<BackupInfo> =
            settings::get(&c, LAST)?.and_then(|v| serde_json::from_str(&v).ok());
        let file_name = path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("")
            .to_string();
        let modified = fs::metadata(path)
            .and_then(|m| m.modified())
            .ok()
            .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
            .map(|d| d.as_millis() as i64)
            .unwrap_or(0);
        Ok(BackupInfo {
            file_name,
            place: stored.as_ref().map(|s| s.place.clone()).unwrap_or_default(),
            at: stored.map(|s| s.at).unwrap_or(modified),
            records,
            students,
            medicines,
        })
    })();
    ok.map_err(|_| AppError::FileUnreadable)
}

/// 백업 파일로 바꾼다. `conn`은 지금 열려 있는 앱 DB이고, 이 함수가 닫는다.
/// 성공하면 새로 연 DB를, 실패하면 원래 DB를 다시 열어 돌려준다(기록은 그대로).
pub fn restore(
    conn: Connection,
    backup: &Path,
    dir: &Path,
    wrap: &dyn KeyWrap,
    now: i64,
    stamp: &str,
) -> (Result<BackupInfo, AppError>, Result<Connection, OpenError>) {
    let info = match inspect(backup) {
        Ok(i) => i,
        Err(e) => return (Err(e), Ok(conn)),
    };
    // 자동 백업은 이 PC의 설정이라 복원한 뒤에도 그대로 둔다 (백업 파일에는 들어 있지 않다)
    let auto = settings::get(&conn, auto_backup::KEY).ok().flatten();
    let p = storage::paths(dir);
    let fresh = dir.join("counseling.restore.db");
    let keep = free_path(dir, &format!("복원 전_{stamp}"));

    // 1) 지금 기록을 데이터 폴더에 한 번 더 백업 2) 백업 파일을 앱 키로 새 DB 파일에 옮김
    let prepared = (|| -> AppResult<()> {
        write(&conn, &keep, "이 PC · 복원 전", now)?;
        for f in [
            fresh.clone(),
            with_suffix(&fresh, "-wal"),
            with_suffix(&fresh, "-shm"),
        ] {
            let _ = fs::remove_file(f);
        }
        touch(&fresh)?;
        // KEY를 안 쓰면 붙인 DB는 지금 DB와 같은 키를 쓴다 (SQLCipher)
        conn.execute_batch(&format!(
            "ATTACH DATABASE {} AS src KEY \"{BACKUP_KEY}\"; ATTACH DATABASE {} AS nw;",
            q(backup)?,
            q(&fresh)?
        ))?;
        let done = (|| -> AppResult<()> {
            conn.query_row("SELECT sqlcipher_export('nw', 'src')", [], |_| Ok(()))?;
            let v: i64 = conn.query_row("PRAGMA src.user_version", [], |r| r.get(0))?;
            conn.execute_batch(&format!("PRAGMA nw.user_version = {v};"))?;
            Ok(())
        })();
        conn.execute_batch("DETACH DATABASE src; DETACH DATABASE nw;")?;
        done
    })();
    if let Err(e) = prepared {
        let _ = fs::remove_file(&fresh);
        return (Err(map_save(e)), Ok(conn));
    }

    // 3) 닫고 파일을 바꿔 끼운 뒤 다시 연다 (스키마가 옛 버전이면 migrate가 올린다)
    drop(conn);
    let old = dir.join(format!("counseling.before-restore-{stamp}.db"));
    let swapped = fs::rename(&p.db, &old).and_then(|_| {
        fs::rename(&fresh, &p.db).inspect_err(|_| {
            let _ = fs::rename(&old, &p.db);
        })
    });
    if swapped.is_err() {
        let _ = fs::remove_file(&fresh);
        return (
            Err(AppError::FileUnwritable),
            storage::open_or_create(dir, wrap),
        );
    }
    for s in ["-wal", "-shm"] {
        let _ = fs::remove_file(with_suffix(&p.db, s));
    }
    match storage::open_or_create(dir, wrap) {
        Ok(c) => {
            if let Some(auto) = auto {
                let _ = settings::set(&c, auto_backup::KEY, &auto);
            }
            (Ok(info), Ok(c))
        }
        Err(_) => {
            // 새 DB를 못 열면 원래 파일로 되돌린다
            let _ = fs::remove_file(&p.db);
            let _ = fs::rename(&old, &p.db);
            (
                Err(AppError::FileUnreadable),
                storage::open_or_create(dir, wrap),
            )
        }
    }
}

/// 기록이 열리지 않을 때(열쇠·기록 파일이 없거나 망가짐) 백업 파일로 되살린다.
/// 지금 기록을 열 수 없어 "복원 전" 백업은 만들지 못한다. 대신 원래 파일을 지우지 않고 이름만 바꿔 남긴다.
/// 새 기록과 새 열쇠를 다 만든 뒤에 바꿔 끼우고, 중간에 실패하면 원래 이름으로 되돌린다.
pub fn restore_unopened(
    backup: &Path,
    dir: &Path,
    wrap: &dyn KeyWrap,
    stamp: &str,
) -> AppResult<(BackupInfo, Connection)> {
    let info = inspect(backup)?;
    fs::create_dir_all(dir).map_err(|_| AppError::FileUnwritable)?;
    let p = storage::paths(dir);
    let fresh = storage::Paths {
        db: dir.join("counseling.restore.db"),
        key: dir.join("db.restore.key"),
    };
    let clear_fresh = || {
        for f in [
            fresh.db.clone(),
            with_suffix(&fresh.db, "-wal"),
            with_suffix(&fresh.db, "-shm"),
            fresh.key.clone(),
        ] {
            let _ = fs::remove_file(f);
        }
    };
    clear_fresh();

    // 1) 새 열쇠로 새 DB를 만들어 백업 내용을 옮긴다. 여기까지 원래 파일은 건드리지 않는다
    let prepared = (|| -> AppResult<()> {
        let key = generate_key().map_err(|_| AppError::Storage)?;
        let blob = wrap.wrap(&key[..]).map_err(|_| AppError::Storage)?;
        storage::write_synced(&fresh.key, &blob).map_err(|_| AppError::FileUnwritable)?;
        let conn = open_encrypted(&fresh.db, &key, true).map_err(|_| AppError::FileUnwritable)?;
        conn.execute_batch(&format!(
            "ATTACH DATABASE {} AS src KEY \"{BACKUP_KEY}\";",
            q(backup)?
        ))?;
        conn.query_row("SELECT sqlcipher_export('main', 'src')", [], |_| Ok(()))?;
        let v: i64 = conn.query_row("PRAGMA src.user_version", [], |r| r.get(0))?;
        conn.execute_batch(&format!(
            "PRAGMA main.user_version = {v}; DETACH DATABASE src;"
        ))?;
        conn.close().map_err(|_| AppError::Storage)
    })();
    if let Err(e) = prepared {
        clear_fresh();
        return Err(map_save(e));
    }

    // 2) 원래 파일(-wal에도 기록이 남아 있을 수 있다)은 이름을 바꿔 남기고 새 파일을 제자리에 둔다
    let kept = dir.join(format!("counseling.unopened-{stamp}.db"));
    let moves = [
        (p.db.clone(), kept.clone()),
        (with_suffix(&p.db, "-wal"), with_suffix(&kept, "-wal")),
        (with_suffix(&p.db, "-shm"), with_suffix(&kept, "-shm")),
        (p.key.clone(), dir.join(format!("db.unopened-{stamp}.key"))),
        (fresh.db.clone(), p.db.clone()),
        (fresh.key.clone(), p.key.clone()),
    ];
    let mut done: Vec<&(PathBuf, PathBuf)> = Vec::new();
    let undo = |done: &[&(PathBuf, PathBuf)]| {
        for (from, to) in done.iter().rev() {
            let _ = fs::rename(to, from);
        }
        clear_fresh();
    };
    for m in &moves {
        if !m.0.exists() {
            continue;
        }
        // Windows의 rename은 있는 파일을 덮어쓰므로 먼저 본다
        if m.1.exists() || fs::rename(&m.0, &m.1).is_err() {
            undo(&done);
            return Err(AppError::FileUnwritable);
        }
        done.push(m);
    }
    match storage::open_or_create(dir, wrap) {
        Ok(c) => Ok((info, c)),
        Err(_) => {
            for s in ["-wal", "-shm"] {
                let _ = fs::remove_file(with_suffix(&p.db, s));
            }
            undo(&done);
            Err(AppError::FileUnreadable)
        }
    }
}

fn map_save(e: AppError) -> AppError {
    match e {
        AppError::Storage => AppError::FileUnwritable,
        e => e,
    }
}

fn with_suffix(p: &Path, s: &str) -> PathBuf {
    let mut o = p.as_os_str().to_owned();
    o.push(s);
    PathBuf::from(o)
}

/// 두 경로가 같은 디스크인지. Windows는 드라이브 글자로, 그 밖은 장치 번호로 본다
pub fn same_disk(a: &Path, b: &Path) -> bool {
    #[cfg(windows)]
    {
        let d = |p: &Path| {
            p.to_str()
                .and_then(|s| s.get(..2))
                .map(str::to_ascii_uppercase)
        };
        d(a).is_some() && d(a) == d(b)
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        match (fs::metadata(a), fs::metadata(b)) {
            (Ok(x), Ok(y)) => x.dev() == y.dev(),
            _ => false,
        }
    }
    #[cfg(not(any(windows, unix)))]
    {
        let _ = (a, b);
        false
    }
}

/// 드라이브 글자가 바뀐 폴더가 있을 만한 자리: 꽂힌 다른 드라이브의 같은 경로
pub(crate) fn same_path_on_other_drives(dir: &Path, data_dir: &Path) -> Vec<PathBuf> {
    drives::list(data_dir)
        .iter()
        .filter_map(|p| swap_root(dir.to_str()?, &p.dir))
        .collect()
}

/// "E:\\보건실", "F:\\" → "F:\\보건실"
fn swap_root(dir: &str, root: &str) -> Option<PathBuf> {
    let (drive, rest) = dir.split_once(":\\")?;
    let moved = (drive.len() == 1).then(|| format!("{root}{rest}"))?;
    (moved != dir).then(|| PathBuf::from(moved))
}

/// 백업 창의 저장할 곳: 꽂힌 USB·외장 디스크(권장)를 먼저, 그다음 이 PC 문서 폴더
pub fn places(data_dir: &Path, documents: Option<&Path>) -> Vec<Place> {
    let mut out = drives::list(data_dir);
    if let Some(doc) = documents.filter(|d| d.is_dir()) {
        let letter = drives::letter(doc);
        out.push(Place {
            dir: doc.to_string_lossy().into_owned(),
            name: match letter {
                Some(l) => format!("이 PC ({l}:) · 문서 폴더"),
                None => "이 PC · 문서 폴더".to_string(),
            },
            free: drives::free(doc),
            removable: false,
            same_disk: same_disk(doc, data_dir),
        });
    }
    out
}

/// 사용자가 고른 폴더의 이름과 같은 디스크 여부
pub fn place_of(dir: &Path, data_dir: &Path) -> Place {
    let letter = drives::letter(dir);
    let name = match (letter, dir.file_name().and_then(|n| n.to_str())) {
        (Some(l), Some(n)) => format!("{n} ({l}:)"),
        (_, Some(n)) => n.to_string(),
        (Some(l), None) => format!("{l}: 드라이브"),
        _ => dir.to_string_lossy().into_owned(),
    };
    Place {
        dir: dir.to_string_lossy().into_owned(),
        name,
        free: drives::free(dir),
        removable: false,
        same_disk: same_disk(dir, data_dir),
    }
}

#[cfg(windows)]
mod drives {
    use std::path::Path;

    use windows_sys::Win32::Storage::FileSystem::{
        GetDiskFreeSpaceExW, GetDriveTypeW, GetLogicalDrives,
    };

    use super::{Place, same_disk};

    const DRIVE_REMOVABLE: u32 = 2;
    const DRIVE_FIXED: u32 = 3;

    fn wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(std::iter::once(0)).collect()
    }

    pub fn letter(p: &Path) -> Option<char> {
        let s = p.to_str()?;
        let mut c = s.chars();
        let l = c.next()?;
        (c.next() == Some(':') && l.is_ascii_alphabetic()).then(|| l.to_ascii_uppercase())
    }

    pub fn free(p: &Path) -> Option<u64> {
        let w = wide(p.to_str()?);
        let mut free = 0u64;
        // SAFETY: w는 0으로 끝나는 UTF-16 문자열, 출력 포인터는 유효한 u64
        let ok = unsafe {
            GetDiskFreeSpaceExW(
                w.as_ptr(),
                &mut free,
                std::ptr::null_mut(),
                std::ptr::null_mut(),
            )
        };
        (ok != 0).then_some(free)
    }

    /// 꽂힌 USB(이동식)와 데이터 폴더가 아닌 다른 고정 디스크(외장 하드는 보통 고정 디스크로 보임)
    pub fn list(data_dir: &Path) -> Vec<Place> {
        // SAFETY: 인자 없는 Win32 호출
        let mask = unsafe { GetLogicalDrives() };
        let mut usb = Vec::new();
        let mut other = Vec::new();
        for i in 0..26u32 {
            if mask & (1 << i) == 0 {
                continue;
            }
            let l = (b'A' + i as u8) as char;
            if l == 'A' || l == 'B' {
                continue;
            }
            let root = format!("{l}:\\");
            let w = wide(&root);
            // SAFETY: w는 0으로 끝나는 UTF-16 문자열
            let kind = unsafe { GetDriveTypeW(w.as_ptr()) };
            let path = Path::new(&root);
            let Some(free) = free(path) else { continue };
            let same = same_disk(path, data_dir);
            match kind {
                DRIVE_REMOVABLE => usb.push(Place {
                    dir: root.clone(),
                    name: format!("USB 드라이브 ({l}:)"),
                    free: Some(free),
                    removable: true,
                    same_disk: same,
                }),
                DRIVE_FIXED if !same => other.push(Place {
                    dir: root.clone(),
                    name: format!("디스크 ({l}:)"),
                    free: Some(free),
                    removable: true,
                    same_disk: false,
                }),
                _ => {}
            }
        }
        usb.extend(other);
        usb
    }
}

#[cfg(not(windows))]
mod drives {
    use std::path::Path;

    use super::Place;

    pub fn letter(_: &Path) -> Option<char> {
        None
    }
    pub fn free(_: &Path) -> Option<u64> {
        None
    }
    pub fn list(_: &Path) -> Vec<Place> {
        Vec::new()
    }
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use crate::students::{self, StudentInput};
    use zeroize::Zeroizing;

    pub(crate) struct FakeWrap;
    impl KeyWrap for FakeWrap {
        fn wrap(&self, plain: &[u8]) -> Result<Vec<u8>, OpenError> {
            Ok(plain.iter().map(|b| b ^ 0x5a).collect())
        }
        fn unwrap(&self, blob: &[u8]) -> Result<Zeroizing<Vec<u8>>, OpenError> {
            Ok(Zeroizing::new(blob.iter().map(|b| b ^ 0x5a).collect()))
        }
    }

    pub(crate) fn add(conn: &Connection, name: &str) -> i64 {
        students::create(
            conn,
            &StudentInput {
                school_year: 2026,
                grade: Some(2),
                class_no: Some(3),
                number: Some(1),
                name: name.into(),
                sex: None,
            },
        )
        .unwrap()
        .id
    }

    #[test]
    fn backup_then_restore_brings_records_back_on_another_pc() {
        let a = tempfile::tempdir().unwrap();
        let usb = tempfile::tempdir().unwrap();
        let conn = storage::open_or_create(a.path(), &FakeWrap).unwrap();
        add(&conn, "가상학생하나");
        let path = file_path(usb.path(), "2026-12-18");
        let info = write(&conn, &path, "USB 드라이브 (E:)", 1000).unwrap();
        assert_eq!(info.file_name, "보듬일지_백업_2026-12-18.bdm");
        assert_eq!((info.students, info.records), (1, 0));
        assert_eq!(last(&conn).unwrap().unwrap(), info);
        // 같은 이름이 있으면 덮어쓰지 않는다
        assert_eq!(
            file_path(usb.path(), "2026-12-18").file_name().unwrap(),
            "보듬일지_백업_2026-12-18_2.bdm"
        );

        // 파일에 이름이 평문으로 보이지 않는다
        let bytes = fs::read(&path).unwrap();
        assert!(
            !bytes
                .windows("가상학생하나".len())
                .any(|w| w == "가상학생하나".as_bytes())
        );
        assert!(!bytes.starts_with(b"SQLite format 3"));

        // 다른 PC(새 데이터 폴더, 다른 키)에서 복원
        let b = tempfile::tempdir().unwrap();
        let other = storage::open_or_create(b.path(), &FakeWrap).unwrap();
        add(&other, "지워질학생");
        assert_eq!(inspect(&path).unwrap().students, 1);
        let (r, c) = restore(other, &path, b.path(), &FakeWrap, 2000, "20261219-0101");
        assert_eq!(r.unwrap().place, "USB 드라이브 (E:)");
        let c = c.unwrap();
        let names: Vec<String> = c
            .prepare("SELECT name FROM student")
            .unwrap()
            .query_map([], |r| r.get(0))
            .unwrap()
            .map(Result::unwrap)
            .collect();
        assert_eq!(names, ["가상학생하나"]);
        assert_eq!(last(&c).unwrap().unwrap().at, 1000);
        // 복원 전 기록은 데이터 폴더에 백업으로 남는다
        let keep = b.path().join("복원 전_20261219-0101.bdm");
        assert_eq!(inspect(&keep).unwrap().students, 1);
        assert!(
            b.path()
                .join("counseling.before-restore-20261219-0101.db")
                .exists()
        );
        drop(c);
        // 다시 열어도 그대로
        let c = storage::open_or_create(b.path(), &FakeWrap).unwrap();
        assert_eq!(counts(&c, "main").unwrap().1, 1);
    }

    #[test]
    fn a_file_that_is_not_a_backup_is_refused_and_nothing_changes() {
        let d = tempfile::tempdir().unwrap();
        let conn = storage::open_or_create(d.path(), &FakeWrap).unwrap();
        add(&conn, "남는학생");
        let junk = d.path().join("x.bdm");
        fs::write(&junk, b"not a backup at all").unwrap();
        assert!(matches!(inspect(&junk), Err(AppError::FileUnreadable)));
        let (r, c) = restore(conn, &junk, d.path(), &FakeWrap, 1, "s");
        assert!(r.is_err());
        assert_eq!(counts(&c.unwrap(), "main").unwrap().1, 1);
    }

    /// v0.1.4까지: 앱을 다시 켜면 백업과 복원이 늘 실패했다 (기록을 처음 만든 실행에서만 됐음)
    #[test]
    fn backup_and_restore_work_after_the_app_is_reopened() {
        let d = tempfile::tempdir().unwrap();
        let usb = tempfile::tempdir().unwrap();
        let conn = storage::open_or_create(d.path(), &FakeWrap).unwrap();
        add(&conn, "가상학생하나");
        drop(conn);

        let conn = storage::open_or_create(d.path(), &FakeWrap).unwrap();
        let bk = file_path(usb.path(), "2026-12-22");
        write(&conn, &bk, "USB", 1000).unwrap();
        assert_eq!(inspect(&bk).unwrap().students, 1);

        conn.execute("DELETE FROM student", []).unwrap();
        let (r, conn) = restore(conn, &bk, d.path(), &FakeWrap, 2000, "s1");
        r.unwrap();
        let conn = conn.unwrap();
        assert_eq!(counts(&conn, "main").unwrap().1, 1);
        // 복원한 기록으로도 다시 백업된다
        write(&conn, &file_path(usb.path(), "2026-12-22"), "USB", 3000).unwrap();
        drop(conn);

        fs::remove_file(storage::paths(d.path()).key).unwrap();
        let (_, conn) = restore_unopened(&bk, d.path(), &FakeWrap, "s2").unwrap();
        write(&conn, &file_path(usb.path(), "2026-12-22"), "USB", 4000).unwrap();
    }

    #[test]
    fn a_folder_is_looked_for_under_another_drive_letter() {
        assert_eq!(
            swap_root("E:\\보건실\\백업", "F:\\"),
            Some(PathBuf::from("F:\\보건실\\백업"))
        );
        assert_eq!(swap_root("E:\\보건실", "E:\\"), None);
        assert_eq!(swap_root("/mnt/usb", "F:\\"), None);
    }

    fn backup_with_one_student(usb: &Path) -> PathBuf {
        let pc = tempfile::tempdir().unwrap();
        let conn = storage::open_or_create(pc.path(), &FakeWrap).unwrap();
        add(&conn, "가상학생하나");
        let path = file_path(usb, "2026-12-18");
        write(&conn, &path, "USB", 1000).unwrap();
        path
    }

    #[test]
    fn unopened_records_are_restored_and_the_original_files_stay() {
        let usb = tempfile::tempdir().unwrap();
        let bk = backup_with_one_student(usb.path());
        for case in [
            OpenError::KeyMissing,
            OpenError::DbMissing,
            OpenError::DbUnreadable,
        ] {
            let d = tempfile::tempdir().unwrap();
            drop(storage::open_or_create(d.path(), &FakeWrap).unwrap());
            let p = storage::paths(d.path());
            match case {
                OpenError::KeyMissing => fs::remove_file(&p.key).unwrap(),
                OpenError::DbMissing => fs::remove_file(&p.db).unwrap(),
                _ => {
                    fs::write(&p.db, vec![7u8; 8192]).unwrap();
                    fs::write(with_suffix(&p.db, "-wal"), b"left").unwrap();
                }
            }
            let before = (fs::read(&p.db).ok(), fs::read(&p.key).ok());
            assert_eq!(
                storage::open_or_create(d.path(), &FakeWrap).unwrap_err(),
                case
            );

            let (info, c) = restore_unopened(&bk, d.path(), &FakeWrap, "20261222-0101").unwrap();
            assert_eq!(info.students, 1);
            assert_eq!(counts(&c, "main").unwrap().1, 1);
            drop(c);
            let c = storage::open_or_create(d.path(), &FakeWrap).unwrap();
            assert_eq!(counts(&c, "main").unwrap().1, 1);

            let kept = (
                fs::read(d.path().join("counseling.unopened-20261222-0101.db")).ok(),
                fs::read(d.path().join("db.unopened-20261222-0101.key")).ok(),
            );
            assert_eq!(kept, before);
            assert!(!d.path().join("counseling.restore.db").exists());
            assert!(!d.path().join("db.restore.key").exists());
        }
    }

    #[test]
    fn a_failed_restore_of_unopened_records_leaves_every_file_as_it_was() {
        let usb = tempfile::tempdir().unwrap();
        let bk = backup_with_one_student(usb.path());
        let d = tempfile::tempdir().unwrap();
        drop(storage::open_or_create(d.path(), &FakeWrap).unwrap());
        let p = storage::paths(d.path());
        fs::write(&p.db, b"broken").unwrap();
        let key = fs::read(&p.key).unwrap();

        let junk = usb.path().join("x.bdm");
        fs::write(&junk, b"not a backup").unwrap();
        assert!(restore_unopened(&junk, d.path(), &FakeWrap, "s").is_err());
        // 열쇠를 남길 이름이 이미 있으면(기록 파일을 옮긴 뒤) 멈추고 되돌린다
        fs::write(d.path().join("db.unopened-s.key"), b"old").unwrap();
        assert!(restore_unopened(&bk, d.path(), &FakeWrap, "s").is_err());

        assert_eq!(fs::read(&p.db).unwrap(), b"broken");
        assert_eq!(fs::read(&p.key).unwrap(), key);
        assert_eq!(
            fs::read(d.path().join("db.unopened-s.key")).unwrap(),
            b"old"
        );
        assert!(!d.path().join("counseling.unopened-s.db").exists());
        assert!(!d.path().join("counseling.restore.db").exists());
    }

    #[test]
    fn banner_shows_after_the_chosen_days_and_snoozes_a_day() {
        let d = tempfile::tempdir().unwrap();
        let conn = storage::open_or_create(d.path(), &FakeWrap).unwrap();
        // 기록이 없으면 알리지 않는다
        assert!(!status(&conn, 100 * DAY_MS).unwrap().due);
        let usb = tempfile::tempdir().unwrap();
        write(&conn, &file_path(usb.path(), "d"), "USB", DAY_MS).unwrap();
        assert!(!status(&conn, 7 * DAY_MS).unwrap().due);
        let s = status(&conn, 8 * DAY_MS).unwrap();
        assert!(s.due);
        assert_eq!(s.days_since, Some(7));
        snooze(&conn, 8 * DAY_MS).unwrap();
        assert!(!status(&conn, 8 * DAY_MS + 1).unwrap().due);
        assert!(status(&conn, 9 * DAY_MS).unwrap().due);
        set_every_days(&conn, 14).unwrap();
        assert!(!status(&conn, 9 * DAY_MS).unwrap().due);
        set_every_days(&conn, 0).unwrap();
        assert!(!status(&conn, 99 * DAY_MS).unwrap().due);
        assert!(set_every_days(&conn, 5).is_err());
    }
}
