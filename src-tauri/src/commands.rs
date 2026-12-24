//! 화면이 부르는 내부 명령 (Tech Spec G). 모든 명령은 Result<T, AppError>를 돌려준다.

use std::path::PathBuf;
use std::sync::Mutex;

use rusqlite::Connection;
use tauri::State;

use crate::AppDb;
use crate::app_error::{AppError, AppResult};
use crate::auto_backup;
use crate::backup;
use crate::export::{self, PrintRows};
use crate::logbook::{self, Filter, History, RecordEdit, RosterRow, SearchResult, YearCount};
use crate::lookups::{self, LookupItem};
use crate::medicines::{self, MedCommit, MedMapping, MedOpened, MedPlan, Medicine, MedicineInput};
use crate::record_import;
use crate::records::{self, Created, Draft, Lookup, LookupKind, NewRecord, RecordRow};
use crate::roster_import::{self, CommitResult, Mapping, Opened, Session};
use crate::search;
use crate::settings::{self, Approval, MedSettings};
use crate::stats::{self, Stats};
use crate::students::{self, Status, Student, StudentInput};
use crate::todos::{self, Todo, TodoInput, TodoRange};
use crate::transports::{self, Transport, TransportInput};

/// 열어 둔 명부 엑셀 (② 열 맞추기 ~ ③ 등록 사이)
#[derive(Default)]
pub struct ImportState(pub Mutex<Option<Session>>);

/// 열어 둔 약품 엑셀
#[derive(Default)]
pub struct MedImportState(pub Mutex<Option<medicines::MedSession>>);

pub(crate) fn with_db<T>(
    db: &AppDb,
    f: impl FnOnce(&mut Connection) -> AppResult<T>,
) -> AppResult<T> {
    let mut guard = db.conn.lock().map_err(|_| AppError::Storage)?;
    let conn = guard.as_mut().ok_or(AppError::NotReady)?;
    f(conn)
}

// ---- 최초 설정 (UI-01) ----

#[tauri::command]
pub fn setup_init(db: State<'_, AppDb>, school_name: String) -> AppResult<()> {
    with_db(&db, |c| students::set_school_name(c, &school_name))
}

// ---- 명부 가져오기 (UI-07 ①②③) ----

#[tauri::command]
pub fn import_open(imp: State<'_, ImportState>, path: String) -> AppResult<Opened> {
    let path = PathBuf::from(path);
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(str::to_ascii_lowercase);
    if !matches!(ext.as_deref(), Some("xlsx" | "xls" | "xlsm")) {
        return Err(AppError::FileUnreadable);
    }
    let sheet = roster_import::read_file(&path)?;
    let file_name = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("명부")
        .to_string();
    let (opened, session) = roster_import::open(sheet, file_name);
    *imp.0.lock().map_err(|_| AppError::Storage)? = Some(session);
    Ok(opened)
}

#[tauri::command]
pub fn import_preview(
    db: State<'_, AppDb>,
    imp: State<'_, ImportState>,
    mapping: Mapping,
    school_year: i64,
) -> AppResult<roster_import::LinkPlan> {
    let guard = imp.0.lock().map_err(|_| AppError::Storage)?;
    let session = guard.as_ref().ok_or(AppError::NoImport)?;
    let list = roster_import::students(session, &mapping, school_year)?;
    with_db(&db, |c| Ok(roster_import::plan_links(c, &list)?.1))
}

#[tauri::command]
pub fn import_commit(
    db: State<'_, AppDb>,
    imp: State<'_, ImportState>,
    mapping: Mapping,
    school_year: i64,
    choices: Vec<roster_import::Choice>,
) -> AppResult<CommitResult> {
    let mut guard = imp.0.lock().map_err(|_| AppError::Storage)?;
    let session = guard.as_ref().ok_or(AppError::NoImport)?;
    let list = roster_import::students(session, &mapping, school_year)?;
    if list.is_empty() {
        return Err(AppError::Validation { field: "rows" });
    }
    let result = with_db(&db, |c| {
        let r = roster_import::commit(c, &list, &choices)?;
        students::set_onboarded(c)?;
        Ok(r)
    })?;
    *guard = None;
    Ok(result)
}

#[tauri::command]
pub fn import_cancel(imp: State<'_, ImportState>) -> AppResult<()> {
    *imp.0.lock().map_err(|_| AppError::Storage)? = None;
    Ok(())
}

// ---- 학생 (UI-04 ① 바로 추가, UI-07 명부) ----

#[tauri::command]
pub fn student_create(db: State<'_, AppDb>, input: StudentInput) -> AppResult<Student> {
    with_db(&db, |c| students::create(c, &input))
}

#[tauri::command]
pub fn student_list(
    db: State<'_, AppDb>,
    school_year: i64,
    include_inactive: bool,
) -> AppResult<Vec<Student>> {
    with_db(&db, |c| students::list(c, school_year, include_inactive))
}

#[tauri::command]
pub fn student_update(db: State<'_, AppDb>, id: i64, input: StudentInput) -> AppResult<Student> {
    with_db(&db, |c| students::update(c, id, &input))
}

#[tauri::command]
pub fn student_set_status(db: State<'_, AppDb>, id: i64, status: Status) -> AppResult<Student> {
    with_db(&db, |c| students::set_status(c, id, status))
}

/// 지난 학년도 학생 바꾸기 후보 (잘못 이은 학생 바로잡기, 12-20)
#[tauri::command]
pub fn student_link_options(db: State<'_, AppDb>, id: i64) -> AppResult<students::LinkOptions> {
    with_db(&db, |c| students::link_options(c, id))
}

/// 지난 학년도 학생을 바꾸거나 끊는다. 고른 학생이 다른 학생과 이어져 있으면 서로 바꾼다
#[tauri::command]
pub fn student_relink(db: State<'_, AppDb>, id: i64, prev_id: Option<i64>) -> AppResult<Student> {
    with_db(&db, |c| students::relink(c, id, prev_id))
}

/// 첫 실행 안내를 마침 (명부 없이 먼저 시작하기, FR-B06)
#[tauri::command]
pub fn onboarding_done(db: State<'_, AppDb>) -> AppResult<()> {
    with_db(&db, |c| students::set_onboarded(c))
}

// ---- 상담 기록 (UI-04 ①~⑥) ----

/// 학생 찾기. 검색어가 비면 최근 상담 학생 5명 (FR-G02)
#[tauri::command]
pub fn student_search(
    db: State<'_, AppDb>,
    q: String,
    school_year: i64,
) -> AppResult<Vec<Student>> {
    if q.chars().count() > 30 {
        return Ok(vec![]);
    }
    with_db(&db, |c| search::search(c, &q, school_year))
}

#[tauri::command]
pub fn students_get(db: State<'_, AppDb>, ids: Vec<i64>) -> AppResult<Vec<Student>> {
    if ids.len() > 30 {
        return Err(AppError::Validation { field: "students" });
    }
    with_db(&db, |c| records::students_by_ids(c, &ids))
}

#[tauri::command]
pub fn lookup_list(db: State<'_, AppDb>, kind: LookupKind) -> AppResult<Vec<Lookup>> {
    with_db(&db, |c| records::lookup_active(c, kind))
}

#[tauri::command]
pub fn record_create(db: State<'_, AppDb>, input: NewRecord) -> AppResult<Created> {
    with_db(&db, |c| records::create(c, &input))
}

/// [from, to) 기간 기록 (UI-05 오늘. 필터는 S6)
#[tauri::command]
pub fn record_list_range(db: State<'_, AppDb>, from: i64, to: i64) -> AppResult<Vec<RecordRow>> {
    if to <= from {
        return Err(AppError::Validation { field: "range" });
    }
    with_db(&db, |c| records::in_range(c, from, to))
}

#[tauri::command]
pub fn draft_get(db: State<'_, AppDb>) -> AppResult<Option<Draft>> {
    with_db(&db, |c| records::draft_get(c))
}

#[tauri::command]
pub fn draft_save(db: State<'_, AppDb>, step: i64, payload: String) -> AppResult<()> {
    with_db(&db, |c| records::draft_save(c, step, &payload))
}

#[tauri::command]
pub fn draft_clear(db: State<'_, AppDb>) -> AppResult<()> {
    with_db(&db, |c| records::draft_clear(c))
}

/// 명부에 학생이 한 명이라도 있는지 (처음 화면 흐름 결정용)
pub fn has_students(conn: &Connection) -> bool {
    conn.query_row("SELECT EXISTS (SELECT 1 FROM student)", [], |r| r.get(0))
        .unwrap_or(false)
}

// ---- 일지 목록·기록 수정·휴지통 (UI-05, UI-06) ----

#[tauri::command]
pub fn record_search(db: State<'_, AppDb>, filter: Filter) -> AppResult<SearchResult> {
    with_db(&db, |c| logbook::search(c, &filter))
}

#[tauri::command]
pub fn record_get(db: State<'_, AppDb>, id: i64) -> AppResult<RecordRow> {
    with_db(&db, |c| logbook::get(c, id))
}

#[tauri::command]
pub fn record_update(db: State<'_, AppDb>, id: i64, input: RecordEdit) -> AppResult<RecordRow> {
    with_db(&db, |c| logbook::update(c, id, &input))
}

#[tauri::command]
pub fn record_delete(db: State<'_, AppDb>, id: i64) -> AppResult<()> {
    with_db(&db, |c| logbook::delete(c, id))
}

#[tauri::command]
pub fn record_restore(db: State<'_, AppDb>, id: i64) -> AppResult<()> {
    with_db(&db, |c| logbook::restore(c, id))
}

#[tauri::command]
pub fn trash_list(db: State<'_, AppDb>) -> AppResult<Vec<RecordRow>> {
    with_db(&db, |c| logbook::trash_list(c))
}

// ---- 반에서 고르기 (UI-04 ①, FR-B03) ----

#[tauri::command]
pub fn class_list(db: State<'_, AppDb>, school_year: i64) -> AppResult<Vec<students::ClassCount>> {
    with_db(&db, |c| students::classes(c, school_year))
}

#[tauri::command]
pub fn class_students(
    db: State<'_, AppDb>,
    school_year: i64,
    grade: i64,
    class_no: i64,
) -> AppResult<Vec<Student>> {
    with_db(&db, |c| {
        students::class_students(c, school_year, grade, class_no)
    })
}

#[tauri::command]
pub fn student_history(db: State<'_, AppDb>, student_id: i64) -> AppResult<History> {
    with_db(&db, |c| logbook::student_history(c, student_id))
}

#[tauri::command]
pub fn student_roster(
    db: State<'_, AppDb>,
    school_year: i64,
    inactive: bool,
) -> AppResult<Vec<RosterRow>> {
    with_db(&db, |c| logbook::roster(c, school_year, inactive))
}

#[tauri::command]
pub fn school_years(db: State<'_, AppDb>) -> AppResult<Vec<YearCount>> {
    with_db(&db, |c| logbook::school_years(c))
}

// ---- 내보내기·인쇄 (UI-08) ----

/// 엑셀 저장. path는 저장 대화상자에서 고른 곳. 저장한 줄 수를 돌려준다.
#[tauri::command]
pub fn export_xlsx(
    db: State<'_, AppDb>,
    filter: Filter,
    path: String,
    utc_offset_min: i64,
) -> AppResult<usize> {
    with_db(&db, |c| {
        export::write_xlsx(c, &filter, std::path::Path::new(&path), utc_offset_min)
    })
}

#[tauri::command]
pub fn print_rows(db: State<'_, AppDb>, filter: Filter) -> AppResult<PrintRows> {
    with_db(&db, |c| export::print_rows(c, &filter))
}

// ---- 설정 (UI-09) ----

#[tauri::command]
pub fn lookup_all(db: State<'_, AppDb>, kind: LookupKind) -> AppResult<Vec<LookupItem>> {
    with_db(&db, |c| lookups::all(c, kind))
}

#[tauri::command]
pub fn lookup_add(db: State<'_, AppDb>, kind: LookupKind, name: String) -> AppResult<LookupItem> {
    with_db(&db, |c| lookups::add(c, kind, &name))
}

#[tauri::command]
pub fn lookup_rename(
    db: State<'_, AppDb>,
    kind: LookupKind,
    id: i64,
    name: String,
) -> AppResult<LookupItem> {
    with_db(&db, |c| lookups::rename(c, kind, id, &name))
}

#[tauri::command]
pub fn lookup_set_active(
    db: State<'_, AppDb>,
    kind: LookupKind,
    id: i64,
    active: bool,
) -> AppResult<LookupItem> {
    with_db(&db, |c| lookups::set_active(c, kind, id, active))
}

#[tauri::command]
pub fn lookup_reorder(
    db: State<'_, AppDb>,
    kind: LookupKind,
    ids: Vec<i64>,
) -> AppResult<Vec<LookupItem>> {
    if ids.len() > lookups::ITEMS_MAX as usize {
        return Err(AppError::Validation { field: "order" });
    }
    with_db(&db, |c| lookups::reorder(c, kind, &ids))
}

#[tauri::command]
pub fn school_name_set(db: State<'_, AppDb>, name: String) -> AppResult<Option<String>> {
    with_db(&db, |c| students::change_school_name(c, &name))
}

// ---- 결재란 (FR-E05) ----

#[tauri::command]
pub fn approval_get(db: State<'_, AppDb>) -> AppResult<Approval> {
    with_db(&db, |c| settings::approval(c))
}

#[tauri::command]
pub fn approval_set(db: State<'_, AppDb>, approval: Approval) -> AppResult<Approval> {
    with_db(&db, |c| settings::set_approval(c, &approval))
}

// ---- 약품 현황 (UI-10, FR-H) ----

#[tauri::command]
pub fn medicine_list(db: State<'_, AppDb>) -> AppResult<Vec<Medicine>> {
    with_db(&db, |c| medicines::list(c))
}

#[tauri::command]
pub fn medicine_create(db: State<'_, AppDb>, input: MedicineInput) -> AppResult<Medicine> {
    with_db(&db, |c| medicines::create(c, &input))
}

#[tauri::command]
pub fn medicine_update(db: State<'_, AppDb>, id: i64, input: MedicineInput) -> AppResult<Medicine> {
    with_db(&db, |c| medicines::update(c, id, &input))
}

#[tauri::command]
pub fn medicine_delete(db: State<'_, AppDb>, id: i64) -> AppResult<()> {
    with_db(&db, |c| medicines::delete(c, id))
}

#[tauri::command]
pub fn medicine_export(db: State<'_, AppDb>, path: String) -> AppResult<usize> {
    with_db(&db, |c| medicines::export(c, std::path::Path::new(&path)))
}

#[tauri::command]
pub fn medicine_template(path: String) -> AppResult<()> {
    medicines::template(std::path::Path::new(&path))
}

// ---- v0.5: 유통기한 알림·약품 정보 (FR-J02), 응급 후송 (FR-J03), 통계 (FR-J05) ----

#[tauri::command]
pub fn med_settings_get(db: State<'_, AppDb>) -> AppResult<MedSettings> {
    with_db(&db, |c| settings::med_settings(c))
}

#[tauri::command]
pub fn med_expiry_days_set(db: State<'_, AppDb>, days: i64) -> AppResult<MedSettings> {
    with_db(&db, |c| settings::set_expiry_days(c, days))
}

#[tauri::command]
pub fn med_expiry_snooze(db: State<'_, AppDb>, today: String) -> AppResult<()> {
    with_db(&db, |c| settings::snooze_expiry(c, &today))
}

#[tauri::command]
pub fn drug_site_set(db: State<'_, AppDb>, site: String) -> AppResult<MedSettings> {
    with_db(&db, |c| settings::set_drug_site(c, &site))
}

/// 약품명을 약품 정보 사이트에서 찾는 주소를 PC의 기본 브라우저로 연다. 앱이 직접 보내는 것은 없다
#[tauri::command]
pub fn drug_info_open(db: State<'_, AppDb>, name: String) -> AppResult<()> {
    let url = with_db(&db, |c| {
        settings::drug_url(&settings::med_settings(c)?.drug_site, &name)
    })?;
    open_in_browser(&url)
}

pub(crate) fn open_in_browser(url: &str) -> AppResult<()> {
    #[cfg(windows)]
    let mut cmd = {
        use std::os::windows::process::CommandExt;
        let mut c = std::process::Command::new("rundll32.exe");
        c.args(["url.dll,FileProtocolHandler", url])
            .creation_flags(0x0800_0000);
        c
    };
    #[cfg(target_os = "macos")]
    let mut cmd = {
        let mut c = std::process::Command::new("open");
        c.arg(url);
        c
    };
    #[cfg(all(unix, not(target_os = "macos")))]
    let mut cmd = {
        let mut c = std::process::Command::new("xdg-open");
        c.arg(url);
        c
    };
    cmd.spawn().map(|_| ()).map_err(|_| AppError::Storage)
}

#[tauri::command]
pub fn todo_list(db: State<'_, AppDb>, range: TodoRange) -> AppResult<Vec<Todo>> {
    with_db(&db, |c| todos::list(c, &range))
}

#[tauri::command]
pub fn todo_create(db: State<'_, AppDb>, input: TodoInput) -> AppResult<Todo> {
    with_db(&db, |c| todos::create(c, &input))
}

#[tauri::command]
pub fn todo_update(db: State<'_, AppDb>, id: i64, input: TodoInput) -> AppResult<Todo> {
    with_db(&db, |c| todos::update(c, id, &input))
}

#[tauri::command]
pub fn todo_set_done(db: State<'_, AppDb>, id: i64, done: bool) -> AppResult<Todo> {
    with_db(&db, |c| todos::set_done(c, id, done))
}

#[tauri::command]
pub fn todo_delete(db: State<'_, AppDb>, id: i64) -> AppResult<()> {
    with_db(&db, |c| todos::delete(c, id))
}

#[tauri::command]
pub fn todo_restore(db: State<'_, AppDb>, todo: Todo) -> AppResult<Todo> {
    with_db(&db, |c| todos::restore(c, &todo))
}

#[tauri::command]
pub fn transport_list(db: State<'_, AppDb>) -> AppResult<Vec<Transport>> {
    with_db(&db, |c| transports::list(c))
}

#[tauri::command]
pub fn transport_create(db: State<'_, AppDb>, input: TransportInput) -> AppResult<Transport> {
    with_db(&db, |c| transports::create(c, &input))
}

#[tauri::command]
pub fn transport_update(
    db: State<'_, AppDb>,
    id: i64,
    input: TransportInput,
) -> AppResult<Transport> {
    with_db(&db, |c| transports::update(c, id, &input))
}

#[tauri::command]
pub fn transport_delete(db: State<'_, AppDb>, id: i64) -> AppResult<()> {
    with_db(&db, |c| transports::delete(c, id))
}

#[tauri::command]
pub fn transport_export(
    db: State<'_, AppDb>,
    path: String,
    utc_offset_min: i64,
) -> AppResult<usize> {
    with_db(&db, |c| {
        transports::export(c, std::path::Path::new(&path), utc_offset_min)
    })
}

#[tauri::command]
pub fn stats_get(db: State<'_, AppDb>, from: i64, to: i64) -> AppResult<Stats> {
    with_db(&db, |c| stats::stats(c, from, to))
}

#[tauri::command]
pub fn stats_export(
    db: State<'_, AppDb>,
    from: i64,
    to: i64,
    period: String,
    path: String,
) -> AppResult<()> {
    with_db(&db, |c| {
        stats::export(c, from, to, &period, std::path::Path::new(&path))
    })
}

fn open_sheet(path: &str) -> AppResult<(roster_import::Sheet, String)> {
    let path = PathBuf::from(path);
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(str::to_ascii_lowercase);
    if !matches!(ext.as_deref(), Some("xlsx" | "xls" | "xlsm")) {
        return Err(AppError::FileUnreadable);
    }
    let sheet = roster_import::read_file(&path)?;
    Ok((sheet, roster_import::file_name_of(&path)))
}

#[tauri::command]
pub fn med_import_open(imp: State<'_, MedImportState>, path: String) -> AppResult<MedOpened> {
    let (sheet, name) = open_sheet(&path)?;
    let (opened, session) = medicines::open(sheet, name);
    *imp.0.lock().map_err(|_| AppError::Storage)? = Some(session);
    Ok(opened)
}

#[tauri::command]
pub fn med_import_preview(
    db: State<'_, AppDb>,
    imp: State<'_, MedImportState>,
    mapping: MedMapping,
) -> AppResult<MedPlan> {
    let guard = imp.0.lock().map_err(|_| AppError::Storage)?;
    let session = guard.as_ref().ok_or(AppError::NoImport)?;
    with_db(&db, |c| medicines::plan(c, session, &mapping))
}

#[tauri::command]
pub fn med_import_commit(
    db: State<'_, AppDb>,
    imp: State<'_, MedImportState>,
    mapping: MedMapping,
    replace: bool,
) -> AppResult<MedCommit> {
    let mut guard = imp.0.lock().map_err(|_| AppError::Storage)?;
    let session = guard.as_ref().ok_or(AppError::NoImport)?;
    let r = with_db(&db, |c| medicines::commit(c, session, &mapping, replace))?;
    *guard = None;
    Ok(r)
}

#[tauri::command]
pub fn med_import_cancel(imp: State<'_, MedImportState>) -> AppResult<()> {
    *imp.0.lock().map_err(|_| AppError::Storage)? = None;
    Ok(())
}

// ---- 자료 백업·복원 (UI-11, FR-F). 비밀번호 없음 (12-19 김지안) ----

pub(crate) fn data_dir(app: &tauri::AppHandle) -> AppResult<PathBuf> {
    use tauri::Manager;
    app.path()
        .app_local_data_dir()
        .map_err(|_| AppError::Storage)
}

#[tauri::command]
pub fn backup_status(db: State<'_, AppDb>) -> AppResult<backup::BackupStatus> {
    with_db(&db, |c| backup::status(c, students::now_ms()))
}

#[tauri::command]
pub fn backup_places(app: tauri::AppHandle) -> AppResult<Vec<backup::Place>> {
    use tauri::Manager;
    let data = data_dir(&app)?;
    let docs = app.path().document_dir().ok();
    Ok(backup::places(&data, docs.as_deref()))
}

/// "다른 곳 고르기…"로 고른 폴더
#[tauri::command]
pub fn backup_place_of(app: tauri::AppHandle, dir: String) -> AppResult<backup::Place> {
    let dir = PathBuf::from(dir);
    if !dir.is_dir() {
        return Err(AppError::FileUnwritable);
    }
    Ok(backup::place_of(&dir, &data_dir(&app)?))
}

/// 파일 이름에 넣어도 되는 날짜 "2026-12-18"인지
pub(crate) fn valid_date(date: &str) -> bool {
    date.len() <= 10 && date.chars().all(|c| c.is_ascii_digit() || c == '-')
}

/// `date`는 화면이 정한 오늘 날짜 "2026-12-18" (파일 이름에만 씀)
#[tauri::command]
pub fn backup_run(
    db: State<'_, AppDb>,
    dir: String,
    place: String,
    date: String,
) -> AppResult<backup::BackupInfo> {
    let dir = PathBuf::from(dir);
    if !dir.is_dir() || !valid_date(&date) {
        return Err(AppError::FileUnwritable);
    }
    let path = backup::file_path(&dir, &date);
    with_db(&db, |c| backup::write(c, &path, &place, students::now_ms()))
}

#[tauri::command]
pub fn backup_every_set(db: State<'_, AppDb>, days: i64) -> AppResult<()> {
    with_db(&db, |c| backup::set_every_days(c, days))
}

#[tauri::command]
pub fn backup_snooze(db: State<'_, AppDb>) -> AppResult<()> {
    with_db(&db, |c| backup::snooze(c, students::now_ms()))
}

#[tauri::command]
pub fn restore_inspect(path: String) -> AppResult<backup::BackupInfo> {
    backup::inspect(&PathBuf::from(path))
}

/// 백업 파일로 바꾼다. `stamp`는 화면이 정한 "20261219-1530" (복원 전 백업 이름에 씀)
#[tauri::command]
pub fn restore_apply(
    app: tauri::AppHandle,
    db: State<'_, AppDb>,
    gate: State<'_, auto_backup::Gate>,
    path: String,
    stamp: String,
) -> AppResult<backup::BackupInfo> {
    if stamp.len() > 20 || !stamp.chars().all(|c| c.is_ascii_digit() || c == '-') {
        return Err(AppError::Validation { field: "stamp" });
    }
    let dir = data_dir(&app)?;
    // 자동 백업이 기록 파일을 열고 있으면 Windows에서 파일을 바꿔 끼울 수 없다. 끝날 때까지 기다린다
    let _no_auto_backup = gate.0.lock().map_err(|_| AppError::Storage)?;
    let mut guard = db.conn.lock().map_err(|_| AppError::Storage)?;
    let mut open_error = db.open_error.lock().map_err(|_| AppError::Storage)?;
    let Some(conn) = guard.take() else {
        // 켤 때 기록이 열리지 않은 상태. 백업으로 되살릴 수 있는 이유일 때만 한다
        if !open_error.is_some_and(|e| e.restorable()) {
            return Err(AppError::NotReady);
        }
        let (info, conn) =
            backup::restore_unopened(&PathBuf::from(path), &dir, &crate::secure::Dpapi, &stamp)?;
        *guard = Some(conn);
        *open_error = None;
        return Ok(info);
    };
    let (result, reopened) = backup::restore(
        conn,
        &PathBuf::from(path),
        &dir,
        &crate::secure::Dpapi,
        students::now_ms(),
        &stamp,
    );
    match reopened {
        Ok(c) => *guard = Some(c),
        Err(e) => {
            *open_error = Some(e);
            return Err(AppError::NotReady);
        }
    }
    result
}

// ---- 기존 상담 기록 가져오기 (UI-12, FR-I) ----

/// 열어 둔 상담 기록 엑셀·csv
#[derive(Default)]
pub struct RecImportState(pub Mutex<Option<record_import::RecSession>>);

#[tauri::command]
pub fn rec_import_open(
    imp: State<'_, RecImportState>,
    path: String,
) -> AppResult<record_import::RecOpened> {
    let path = PathBuf::from(path);
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(str::to_ascii_lowercase);
    if !matches!(ext.as_deref(), Some("xlsx" | "xls" | "xlsm" | "csv")) {
        return Err(AppError::FileUnreadable);
    }
    let sheet = roster_import::read_file_max(&path, record_import::MAX_ROWS)?;
    let (opened, session) = record_import::open(sheet, roster_import::file_name_of(&path));
    *imp.0.lock().map_err(|_| AppError::Storage)? = Some(session);
    Ok(opened)
}

/// `tz_offset`는 화면의 Date.getTimezoneOffset() (한국 -540)
#[tauri::command]
pub fn rec_import_preview(
    db: State<'_, AppDb>,
    imp: State<'_, RecImportState>,
    mapping: record_import::RecMapping,
    tz_offset: i64,
) -> AppResult<record_import::RecPlan> {
    let guard = imp.0.lock().map_err(|_| AppError::Storage)?;
    let session = guard.as_ref().ok_or(AppError::NoImport)?;
    with_db(&db, |c| {
        record_import::plan(c, session, &mapping, tz_offset)
    })
}

#[tauri::command]
pub fn rec_import_commit(
    db: State<'_, AppDb>,
    imp: State<'_, RecImportState>,
    mapping: record_import::RecMapping,
    tz_offset: i64,
    add_categories: bool,
    add_actions: bool,
) -> AppResult<record_import::RecCommit> {
    let mut guard = imp.0.lock().map_err(|_| AppError::Storage)?;
    let session = guard.as_ref().ok_or(AppError::NoImport)?;
    let r = with_db(&db, |c| {
        record_import::commit(c, session, &mapping, tz_offset, add_categories, add_actions)
    })?;
    *guard = None;
    Ok(r)
}

#[tauri::command]
pub fn rec_import_cancel(imp: State<'_, RecImportState>) -> AppResult<()> {
    *imp.0.lock().map_err(|_| AppError::Storage)? = None;
    Ok(())
}

#[tauri::command]
pub fn import_batches(db: State<'_, AppDb>) -> AppResult<Vec<record_import::Batch>> {
    with_db(&db, |c| record_import::batches(c))
}

#[tauri::command]
pub fn import_undo(db: State<'_, AppDb>, id: i64) -> AppResult<record_import::Undone> {
    with_db(&db, |c| record_import::undo(c, id))
}
