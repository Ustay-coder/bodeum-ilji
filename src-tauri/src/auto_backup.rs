//! 자동 백업 (유료화 계획 2단계). 한 번 고른 곳에 정한 날마다 저절로 저장한다.
//!
//! - 고른 곳 아래에 전용 폴더와 표시 파일을 만든다. 표시가 맞는 폴더에만 저장하므로, 같은 드라이브 글자로 꽂힌
//!   다른 USB에 학생 기록이 저절로 저장되지 않고, 외장하드의 드라이브 글자가 바뀌어도 찾아간다.
//! - 설정은 이 PC 것이다. 백업 파일에 담지 않고, 이 PC에서 복원하면 그대로 남긴다 (backup.rs).
//! - 저장할 때는 DB 연결을 따로 열어 읽는다. 상담 기록 저장과 화면을 막지 않는다.
//! - 지우는 것은 이 폴더의 자동 백업 파일뿐이고, 새 백업이 제대로 열리는지 확인한 뒤에만 지운다.

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use rusqlite::Connection;
use serde::{Deserialize, Serialize};

use crate::app_error::{AppError, AppResult};
use crate::backup::{self, BackupInfo, DAY_MS, EXT};
use crate::secure::generate_key;
use crate::settings;

pub(crate) const KEY: &str = "auto_backup";
const FOLDER: &str = "보듬일지 자동 백업";
const MARKER: &str = "이 폴더를 지우지 마세요.txt";
const PREFIX: &str = "보듬일지_자동백업_";
const KEEP: usize = 10;
const EVERY: [i64; 3] = [1, 3, 7];
/// 어제보다 조금 일찍 켜도 오늘 몫을 저장하도록 앞당겨 주는 시간
const EARLY_MS: i64 = 4 * 60 * 60 * 1000;

/// 자동 백업과 복원이 동시에 기록 파일을 잡지 않게 한다
#[derive(Default)]
pub struct Gate(pub Mutex<()>);

/// app_setting에 저장하는 값. 꺼도 `id`는 남겨, 다시 켜면 쓰던 폴더를 이어 쓴다
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AutoBackup {
    pub on: bool,
    /// 전용 폴더 안의 표시 파일에 적은 값
    pub id: String,
    /// 전용 폴더
    pub dir: PathBuf,
    pub place: String,
    pub every_days: i64,
    pub last_at: Option<i64>,
    /// 마지막 시도에서 폴더는 찾았지만 저장하지 못했는지
    pub failed: bool,
}

/// 설정 › 자료 백업의 "자동 백업"
#[derive(Debug, PartialEq, Eq, Serialize)]
pub struct AutoStatus {
    pub place: String,
    pub every_days: i64,
    pub last_at: Option<i64>,
    /// 저장할 폴더가 지금 보이는지 (외장하드가 꽂혀 있는지)
    pub connected: bool,
    pub failed: bool,
}

pub fn load(conn: &Connection) -> AppResult<Option<AutoBackup>> {
    Ok(settings::get(conn, KEY)?.and_then(|v| serde_json::from_str(&v).ok()))
}

fn save(conn: &Connection, a: &AutoBackup) -> AppResult<()> {
    let json = serde_json::to_string(a).map_err(|_| AppError::Storage)?;
    settings::set(conn, KEY, &json)
}

fn load_on(conn: &Connection) -> AppResult<Option<AutoBackup>> {
    Ok(load(conn)?.filter(|a| a.on))
}

fn check_every(days: i64) -> AppResult<()> {
    if EVERY.contains(&days) {
        return Ok(());
    }
    Err(AppError::Validation {
        field: "every_days",
    })
}

/// 고른 곳에 전용 폴더를 만들고 켠다. 다른 PC가 쓰는 폴더가 이미 있으면 섞이지 않게 번호를 붙인다.
pub fn turn_on(conn: &Connection, chosen: &Path, place: &str, every_days: i64) -> AppResult<()> {
    check_every(every_days)?;
    let id = match load(conn)? {
        Some(a) => a.id,
        None => hex::encode(&generate_key().map_err(|_| AppError::Storage)?[..16]),
    };
    let dir = own_folder(chosen, &id)?;
    save(
        conn,
        &AutoBackup {
            on: true,
            id,
            dir,
            place: place.to_string(),
            every_days,
            last_at: None,
            failed: false,
        },
    )
}

fn own_folder(chosen: &Path, id: &str) -> AppResult<PathBuf> {
    for n in 1..100 {
        let dir = chosen.join(match n {
            1 => FOLDER.to_string(),
            n => format!("{FOLDER} {n}"),
        });
        if has_marker(&dir, id) {
            return Ok(dir);
        }
        if dir.exists() {
            continue;
        }
        let text = format!(
            "보듬일지가 자동 백업을 저장하는 폴더예요.\r\n이 파일을 지우면 자동 백업이 멈춰요.\r\n{id}\r\n"
        );
        fs::create_dir(&dir)
            .and_then(|()| fs::write(dir.join(MARKER), text))
            .map_err(|_| AppError::FileUnwritable)?;
        return Ok(dir);
    }
    Err(AppError::FileUnwritable)
}

fn has_marker(dir: &Path, id: &str) -> bool {
    fs::read_to_string(dir.join(MARKER)).is_ok_and(|t| t.lines().any(|l| l == id))
}

pub fn set_every(conn: &Connection, days: i64) -> AppResult<()> {
    check_every(days)?;
    let mut a = load_on(conn)?.ok_or(AppError::NotReady)?;
    a.every_days = days;
    save(conn, &a)
}

/// 끈다. 저장해 둔 백업 파일은 지우지 않는다
pub fn turn_off(conn: &Connection) -> AppResult<()> {
    match load(conn)? {
        Some(a) => save(conn, &AutoBackup { on: false, ..a }),
        None => Ok(()),
    }
}

/// 전용 폴더를 찾는다. 드라이브 글자가 바뀌었으면 다른 드라이브의 같은 자리도 본다
fn locate(a: &AutoBackup, data_dir: &Path) -> Option<PathBuf> {
    if has_marker(&a.dir, &a.id) {
        return Some(a.dir.clone());
    }
    backup::same_path_on_other_drives(&a.dir, data_dir)
        .into_iter()
        .find(|d| has_marker(d, &a.id))
}

/// "외장하드 (E:)"를 E:에서 F:로 옮겨 간 폴더에 맞춰 "외장하드 (F:)"로
fn place_at(place: &str, from: &Path, to: &Path) -> String {
    let drive = |p: &Path| {
        let (letter, _) = p.to_str()?.split_once(":\\")?;
        Some(format!("({letter}:)"))
    };
    match (drive(from), drive(to)) {
        (Some(old), Some(new)) => place.replace(&old, &new),
        _ => place.to_string(),
    }
}

pub fn status_of(a: AutoBackup, data_dir: &Path) -> AutoStatus {
    let found = locate(&a, data_dir);
    AutoStatus {
        connected: found.is_some(),
        place: found.map_or_else(|| a.place.clone(), |to| place_at(&a.place, &a.dir, &to)),
        every_days: a.every_days,
        last_at: a.last_at,
        failed: a.failed,
    }
}

/// 저장할 때가 됐는지. PC 시계가 앞서 있다가 돌아온 경우에도 멈춰 있지 않게 차이의 크기로 본다
fn is_due(a: &AutoBackup, now: i64) -> bool {
    a.last_at
        .is_none_or(|t| (now - t).abs() >= a.every_days * DAY_MS - EARLY_MS)
}

/// 때가 됐고 저장할 곳이 보이면 저장한다. 할 일이 없거나 외장하드가 없으면 None
pub fn run(
    conn: &Connection,
    data_dir: &Path,
    date: &str,
    now: i64,
) -> AppResult<Option<BackupInfo>> {
    let Some(a) = load_on(conn)?.filter(|a| is_due(a, now)) else {
        return Ok(None);
    };
    let Some(dir) = locate(&a, data_dir) else {
        return Ok(None);
    };
    let place = place_at(&a.place, &a.dir, &dir);
    let result = write_and_prune(conn, &dir, &place, date, now);
    // 저장하는 동안 화면에서 끄거나 바꿨을 수 있으니 다시 읽어, 같은 폴더일 때만 결과를 적는다
    if let Some(mut latest) = load(conn)?.filter(|l| l.dir == a.dir) {
        latest.failed = result.is_err();
        if result.is_ok() {
            latest.last_at = Some(now);
            latest.dir = dir;
            latest.place = place;
        }
        save(conn, &latest)?;
    }
    result.map(Some)
}

fn write_and_prune(
    conn: &Connection,
    dir: &Path,
    place: &str,
    date: &str,
    now: i64,
) -> AppResult<BackupInfo> {
    // 저장하다 외장하드가 빠지면 남는 임시 파일
    for f in own_files(dir, ".tmp") {
        let _ = fs::remove_file(f);
    }
    let path = backup::free_path(dir, &format!("{PREFIX}{date}"));
    let info = backup::write(conn, &path, place, now)?;
    if backup::inspect(&path).ok().as_ref() != Some(&info) {
        let _ = fs::remove_file(&path);
        return Err(AppError::FileUnwritable);
    }
    prune(dir, &path);
    Ok(info)
}

/// 이 폴더의 자동 백업 파일 (`suffix`는 ".bdm" 뒤에 붙는 것), 오래된 것부터
fn own_files(dir: &Path, suffix: &str) -> Vec<PathBuf> {
    let end = format!(".{EXT}{suffix}");
    let mut files: Vec<_> = fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .map(|e| e.path())
        .filter(|p| {
            p.file_name()
                .and_then(|n| n.to_str())
                .is_some_and(|n| n.starts_with(PREFIX) && n.ends_with(&end))
        })
        .collect();
    files.sort_by_key(|p| {
        let modified = fs::metadata(p).and_then(|m| m.modified()).ok();
        (modified, p.clone())
    });
    files
}

/// 최근 10개만 남긴다. 지우지 못한 파일은 다음에 다시 지운다. 방금 만든 것은 시계가 틀려도 지우지 않는다
fn prune(dir: &Path, newest: &Path) {
    let mut old = own_files(dir, "");
    old.retain(|p| p != newest);
    let extra = (old.len() + 1).saturating_sub(KEEP);
    for f in old.iter().take(extra) {
        let _ = fs::remove_file(f);
    }
}

/// 화면이 부르는 명령. 외장하드가 느리게 깨어나도 창이 멈추지 않게 모두 다른 스레드에서 돈다
pub mod commands {
    use std::path::PathBuf;
    use std::sync::TryLockError;

    use tauri::{AppHandle, State};

    use super::{AutoStatus, Gate, load_on, run, set_every, status_of, turn_off, turn_on};
    use crate::AppDb;
    use crate::app_error::{AppError, AppResult};
    use crate::backup::BackupInfo;
    use crate::commands::{data_dir, valid_date, with_db};
    use crate::{secure, storage, students};

    #[tauri::command(async)]
    pub fn auto_backup_status(
        app: AppHandle,
        db: State<'_, AppDb>,
    ) -> AppResult<Option<AutoStatus>> {
        // 폴더를 찾는 동안 기록 연결을 잡고 있지 않는다
        let auto = with_db(&db, |c| load_on(c))?;
        let dir = data_dir(&app)?;
        Ok(auto.map(|a| status_of(a, &dir)))
    }

    /// `dir`은 저장할 곳으로 고른 폴더나 드라이브. 그 아래에 전용 폴더를 만든다
    #[tauri::command(async)]
    pub fn auto_backup_on(
        db: State<'_, AppDb>,
        dir: String,
        place: String,
        days: i64,
    ) -> AppResult<()> {
        with_db(&db, |c| turn_on(c, &PathBuf::from(dir), &place, days))
    }

    #[tauri::command(async)]
    pub fn auto_backup_every_set(db: State<'_, AppDb>, days: i64) -> AppResult<()> {
        with_db(&db, |c| set_every(c, days))
    }

    #[tauri::command(async)]
    pub fn auto_backup_off(db: State<'_, AppDb>) -> AppResult<()> {
        with_db(&db, |c| turn_off(c))
    }

    /// 때가 됐으면 저장한다. `date`는 화면이 정한 오늘 날짜 (파일 이름에만 씀)
    #[tauri::command(async)]
    pub fn auto_backup_run(
        app: AppHandle,
        db: State<'_, AppDb>,
        gate: State<'_, Gate>,
        date: String,
    ) -> AppResult<Option<BackupInfo>> {
        if !valid_date(&date) {
            return Err(AppError::Validation { field: "date" });
        }
        let _one_at_a_time = match gate.0.try_lock() {
            Ok(g) => g,
            // 이미 저장하는 중이거나 복원하는 중이면 다음 차례에 한다
            Err(TryLockError::WouldBlock) => return Ok(None),
            Err(TryLockError::Poisoned(_)) => return Err(AppError::Storage),
        };
        if with_db(&db, |c| load_on(c))?.is_none() {
            return Ok(None);
        }
        let dir = data_dir(&app)?;
        let conn = storage::open_another(&dir, &secure::Dpapi).map_err(|_| AppError::Storage)?;
        run(&conn, &dir, &date, students::now_ms())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::backup::tests::{FakeWrap, add};
    use crate::storage;

    struct Pc {
        data: tempfile::TempDir,
        usb: tempfile::TempDir,
        conn: Connection,
    }

    impl Pc {
        fn new() -> Self {
            let data = tempfile::tempdir().unwrap();
            drop(storage::open_or_create(data.path(), &FakeWrap).unwrap());
            let conn = storage::open_or_create(data.path(), &FakeWrap).unwrap();
            add(&conn, "가상학생하나");
            Pc {
                data,
                usb: tempfile::tempdir().unwrap(),
                conn,
            }
        }
        fn on(self, days: i64) -> Self {
            turn_on(&self.conn, self.usb.path(), "외장하드", days).unwrap();
            self
        }
        fn run(&self, now: i64) -> AppResult<Option<BackupInfo>> {
            run(&self.conn, self.data.path(), "2026-12-23", now)
        }
        fn auto(&self) -> AutoBackup {
            load(&self.conn).unwrap().unwrap()
        }
        fn files(&self) -> usize {
            own_files(&self.auto().dir, "").len()
        }
    }

    #[test]
    fn it_saves_when_the_chosen_days_pass_and_not_before() {
        let pc = Pc::new().on(3);
        assert_eq!(pc.run(0).unwrap().unwrap().students, 1);
        assert!(pc.run(DAY_MS).unwrap().is_none());
        set_every(&pc.conn, 1).unwrap();
        // 어제보다 조금 일찍 켜도 저장한다
        assert!(pc.run(DAY_MS - EARLY_MS).unwrap().is_some());
        // 시계가 앞서 있다가 돌아와도 멈춰 있지 않는다
        assert!(pc.run(-DAY_MS).unwrap().is_some());
        assert_eq!(pc.files(), 3);
        assert!(set_every(&pc.conn, 2).is_err());
        turn_off(&pc.conn).unwrap();
        assert!(pc.run(90 * DAY_MS).unwrap().is_none());
        assert_eq!(pc.files(), 3);
    }

    #[test]
    fn only_the_ten_newest_automatic_backups_stay() {
        let pc = Pc::new().on(1);
        let dir = pc.auto().dir;
        let mine = backup::file_path(&dir, "2026-01-01");
        backup::write(&pc.conn, &mine, "직접", 1).unwrap();
        let left = dir.join(format!("{PREFIX}2026-01-01.{EXT}.tmp"));
        fs::write(&left, b"half").unwrap();
        for day in 0..13 {
            pc.run(day * DAY_MS).unwrap().unwrap();
        }
        assert_eq!(pc.files(), KEEP);
        assert!(mine.exists(), "직접 만든 백업은 지우지 않는다");
        assert!(!left.exists());
        let newest = own_files(&dir, "").pop().unwrap();
        assert_eq!(backup::inspect(&newest).unwrap().at, 12 * DAY_MS);
    }

    #[test]
    fn it_waits_for_the_disk_and_never_writes_to_another_one() {
        let pc = Pc::new().on(1);
        let dir = pc.auto().dir;
        let away = pc.usb.path().join("뺀 외장하드");
        fs::rename(&dir, &away).unwrap();
        assert!(pc.run(0).unwrap().is_none());
        // 같은 자리에 이름이 같은 폴더가 있어도 표시가 다르면 저장하지 않는다
        fs::create_dir(&dir).unwrap();
        fs::write(dir.join(MARKER), "다른 표시").unwrap();
        assert!(pc.run(0).unwrap().is_none());
        assert_eq!(fs::read_dir(&dir).unwrap().count(), 1);
        assert!(!status_of(pc.auto(), pc.data.path()).connected);

        fs::remove_dir_all(&dir).unwrap();
        fs::rename(&away, &dir).unwrap();
        assert!(status_of(pc.auto(), pc.data.path()).connected);
        assert!(pc.run(0).unwrap().is_some());
    }

    #[test]
    fn the_place_name_follows_the_drive_letter() {
        let at = |d: &str| PathBuf::from(format!("{d}:\\백업"));
        assert_eq!(
            place_at("외장하드 (E:)", &at("E"), &at("F")),
            "외장하드 (F:)"
        );
        assert_eq!(place_at("백업", &at("E"), Path::new("/mnt")), "백업");
    }

    #[test]
    fn a_failed_save_keeps_older_backups_and_is_tried_again() {
        let pc = Pc::new().on(1);
        pc.run(0).unwrap().unwrap();
        // 임시 파일 자리를 폴더로 막아 저장이 실패하게 한다
        let block = pc
            .auto()
            .dir
            .join(format!("{PREFIX}2026-12-23_2.{EXT}.tmp"));
        fs::create_dir(&block).unwrap();
        assert!(pc.run(DAY_MS).is_err());
        assert!(pc.auto().failed);
        assert_eq!(pc.auto().last_at, Some(0));
        assert_eq!(pc.files(), 1);
        fs::remove_dir(&block).unwrap();
        assert!(pc.run(DAY_MS + 1).unwrap().is_some());
        assert!(!pc.auto().failed);
    }

    #[test]
    fn two_pcs_on_one_disk_use_separate_folders() {
        let a = Pc::new().on(1);
        let b = Pc::new();
        turn_on(&b.conn, a.usb.path(), "외장하드", 1).unwrap();
        assert_ne!(a.auto().dir, b.auto().dir);
        // 껐다 켜면 쓰던 폴더를 이어 쓴다
        let before = a.auto().dir;
        turn_off(&a.conn).unwrap();
        turn_on(&a.conn, a.usb.path(), "외장하드", 1).unwrap();
        assert_eq!(a.auto().dir, before);
    }

    #[test]
    fn records_can_be_saved_while_another_connection_backs_up() {
        let pc = Pc::new().on(1);
        let other = storage::open_another(pc.data.path(), &FakeWrap).unwrap();
        // 백업이 읽는 중인 것처럼 읽기 트랜잭션을 잡아 두고 기록을 저장한다
        other
            .execute_batch("BEGIN; SELECT count(*) FROM student;")
            .unwrap();
        settings::set(&pc.conn, "school_name", "가상학교").unwrap();
        other.execute_batch("COMMIT;").unwrap();
        let info = run(&other, pc.data.path(), "2026-12-23", 0)
            .unwrap()
            .unwrap();
        assert_eq!(info.students, 1);
        assert_eq!(backup::last(&pc.conn).unwrap().unwrap(), info);
    }

    #[test]
    fn the_setting_stays_on_this_pc_after_restore_and_does_not_travel() {
        let pc = Pc::new().on(1);
        pc.run(0).unwrap().unwrap();
        let auto = pc.auto();
        let file = own_files(&auto.dir, "").pop().unwrap();
        let (r, c) = backup::restore(pc.conn, &file, pc.data.path(), &FakeWrap, 1, "s");
        r.unwrap();
        assert_eq!(load(&c.unwrap()).unwrap(), Some(auto));

        let new_pc = Pc::new();
        let (r, c) = backup::restore(new_pc.conn, &file, new_pc.data.path(), &FakeWrap, 1, "s");
        r.unwrap();
        assert_eq!(load(&c.unwrap()).unwrap(), None);
    }

    #[test]
    fn the_banner_waits_for_the_automatic_backup_first() {
        let pc = Pc::new().on(7);
        pc.run(0).unwrap().unwrap();
        backup::set_every_days(&pc.conn, 3).unwrap();
        let due = |now| backup::status(&pc.conn, now).unwrap().due;
        assert!(!due(7 * DAY_MS));
        assert!(due(8 * DAY_MS));
        assert!(backup::status(&pc.conn, 0).unwrap().auto_on);
    }
}
