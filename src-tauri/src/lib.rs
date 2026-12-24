//! 보듬일지 앱 셸.
//!
//! S1: 창 하나, 앱 하나만 실행, 상태 확인 명령.
//! S2: 시작할 때 암호화 DB(SQLCipher)와 DPAPI 키를 열거나 처음 만든다.
//! S3: 스키마 v1과 기본 분류·조치 목록, 학년도 규칙.
//! S4: 최초 설정, 학생 명부, 엑셀 가져오기, 바로 추가.
//! S6: 일지 목록 본판, 기록 고치기·휴지통, 학생 이력, 학생 명부.
//! S7: 엑셀 내보내기, 인쇄 미리보기, 설정(학교 이름, 분류·조치 관리).
//! S5: 상담 기록 6단계(학생 찾기, 저장, 여러 학생), 임시 저장. 학교명 첫 화면 대신 첫 실행 안내.
//! Tech Spec C, E, G 참고.

pub mod app_error;
pub mod auto_backup;
pub mod backup;
pub mod chosung;
pub mod commands;
pub mod db;
pub mod error;
pub mod export;
pub mod logbook;
pub mod lookups;
pub mod medicines;
mod perf;
pub mod record_import;
mod records;
pub mod roster_import;
pub mod schema;
pub mod school_year;
pub mod search;
pub mod secure;
pub mod settings;
pub mod stats;
pub mod storage;
pub mod students;
pub mod support;
pub mod todos;
pub mod transports;
#[cfg(desktop)]
pub mod update;

use std::sync::Mutex;

use rusqlite::Connection;
use serde::Serialize;
use tauri::Manager;

use crate::error::OpenError;

/// 앱이 하나만 쓰는 DB 연결 (T5). 열지 못했으면 이유를 함께 둔다.
pub struct AppDb {
    pub conn: Mutex<Option<Connection>>,
    /// 백업으로 되살리면 비운다
    pub open_error: Mutex<Option<OpenError>>,
}

/// 화면이 앱 상태를 확인할 때 받는 값 (Tech Spec G `app_status`).
#[derive(Debug, Serialize, PartialEq, Eq)]
pub struct AppStatus {
    pub version: &'static str,
    /// 첫 실행 안내(명부 가져오기 또는 명부 없이 시작)를 마쳤는지
    pub initialized: bool,
    /// 명부에 학생이 있는지. 없으면 처음 흐름에서 명부 가져오기를 보여준다
    pub has_students: bool,
    /// 상담 기록이 하나라도 있는지 (지운 것 빼고). 없으면 "엑셀로 쓰던 기록 가져오기" 입구를 보여 준다
    pub has_records: bool,
    pub school_name: Option<String>,
    /// 암호화 저장소가 열렸는지
    pub storage_ready: bool,
    /// 열지 못한 이유 코드 (예: DB_OTHER_ACCOUNT)
    pub open_error: Option<OpenError>,
}

pub fn status_of(db: &AppDb) -> AppStatus {
    let guard = db.conn.lock().ok();
    let conn = guard.as_ref().and_then(|g| g.as_ref());
    let school_name = conn.and_then(|c| students::school_name(c).ok().flatten());
    let has_students = conn.is_some_and(commands::has_students);
    let has_records = conn.is_some_and(|c| {
        c.query_row(
            "SELECT EXISTS (SELECT 1 FROM counseling_record WHERE deleted_at IS NULL)",
            [],
            |r| r.get::<_, bool>(0),
        )
        .unwrap_or(false)
    });
    let onboarded = conn.is_some_and(|c| students::onboarded(c).unwrap_or(false));
    AppStatus {
        version: env!("CARGO_PKG_VERSION"),
        // S4까지 학교명을 넣었거나 학생이 있으면 이미 시작한 것으로 본다
        initialized: onboarded || has_students || school_name.is_some(),
        has_students,
        has_records,
        school_name,
        storage_ready: conn.is_some(),
        open_error: db.open_error.lock().ok().and_then(|e| *e),
    }
}

#[tauri::command]
fn app_status(db: tauri::State<'_, AppDb>) -> AppStatus {
    status_of(&db)
}

fn open_app_db(app: &tauri::AppHandle) -> AppDb {
    let opened = app
        .path()
        .app_local_data_dir()
        .map_err(|_| OpenError::Storage)
        .and_then(|dir| storage::open_or_create(&dir, &secure::Dpapi));
    match opened {
        Ok(conn) => {
            // 30일 지난 휴지통 기록 정리 (T12). 실패해도 앱은 연다.
            let _ = logbook::purge_trash(&conn, students::now_ms());
            AppDb {
                conn: Mutex::new(Some(conn)),
                open_error: Mutex::new(None),
            }
        }
        Err(e) => AppDb {
            conn: Mutex::new(None),
            open_error: Mutex::new(Some(e)),
        },
    }
}

/// 기본 창(1280x800)이 화면 작업 영역보다 크면(노트북, 화면 배율 125~150%) 아래가
/// 작업 표시줄에 가려 버튼이 안 보인다. 그럴 땐 창을 최대화해 작업 영역에 맞춘다.
#[cfg(desktop)]
fn fit_to_screen(window: &tauri::WebviewWindow) {
    let (Ok(Some(monitor)), Ok(size)) = (window.current_monitor(), window.outer_size()) else {
        return;
    };
    let area = monitor.work_area().size;
    if size.width > area.width || size.height > area.height {
        let _ = window.maximize();
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();

    // 앱을 하나만 실행해 DB 동시 쓰기를 막는다 (Tech Spec T6).
    // 두 번째 실행은 이미 열린 창을 앞으로 가져온다.
    // 자동 업데이트: 켤 때 새 버전 확인 (update.rs). 화면 권한은 주지 않고 내부 명령 두 개로만 쓴다
    #[cfg(desktop)]
    let builder = builder
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(update::PendingUpdate::default());

    #[cfg(desktop)]
    let builder = builder.plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
        if let Some(window) = app.get_webview_window("main") {
            let _ = window.unminimize();
            let _ = window.set_focus();
        }
    }));

    builder
        .plugin(tauri_plugin_dialog::init())
        .manage(auto_backup::Gate::default())
        .manage(commands::ImportState::default())
        .manage(commands::MedImportState::default())
        .manage(commands::RecImportState::default())
        .setup(|app| {
            let db = open_app_db(app.handle());
            app.manage(db);
            #[cfg(desktop)]
            if let Some(window) = app.get_webview_window("main") {
                fit_to_screen(&window);
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            app_status,
            commands::setup_init,
            commands::import_open,
            commands::import_preview,
            commands::import_commit,
            commands::import_cancel,
            commands::student_create,
            commands::student_list,
            commands::student_update,
            commands::student_set_status,
            commands::student_link_options,
            commands::student_relink,
            commands::onboarding_done,
            commands::student_search,
            commands::students_get,
            commands::lookup_list,
            commands::record_create,
            commands::record_list_range,
            commands::draft_get,
            commands::draft_save,
            commands::draft_clear,
            commands::record_search,
            commands::record_get,
            commands::record_update,
            commands::record_delete,
            commands::record_restore,
            commands::trash_list,
            commands::student_history,
            commands::class_list,
            commands::class_students,
            commands::student_roster,
            commands::school_years,
            commands::export_xlsx,
            commands::print_rows,
            commands::lookup_all,
            commands::lookup_add,
            commands::lookup_rename,
            commands::lookup_set_active,
            commands::lookup_reorder,
            commands::school_name_set,
            commands::approval_get,
            commands::approval_set,
            commands::med_settings_get,
            commands::med_expiry_days_set,
            commands::med_expiry_snooze,
            commands::drug_site_set,
            commands::drug_info_open,
            commands::todo_list,
            commands::todo_create,
            commands::todo_update,
            commands::todo_set_done,
            commands::todo_delete,
            commands::todo_restore,
            commands::transport_list,
            commands::transport_create,
            commands::transport_update,
            commands::transport_delete,
            commands::transport_export,
            commands::stats_get,
            commands::stats_export,
            commands::medicine_list,
            commands::medicine_create,
            commands::medicine_update,
            commands::medicine_delete,
            commands::medicine_export,
            commands::medicine_template,
            commands::med_import_open,
            commands::med_import_preview,
            commands::med_import_commit,
            commands::med_import_cancel,
            commands::backup_status,
            commands::backup_places,
            commands::backup_place_of,
            commands::backup_run,
            commands::backup_every_set,
            commands::backup_snooze,
            auto_backup::commands::auto_backup_status,
            auto_backup::commands::auto_backup_on,
            auto_backup::commands::auto_backup_every_set,
            auto_backup::commands::auto_backup_off,
            auto_backup::commands::auto_backup_run,
            commands::restore_inspect,
            commands::restore_apply,
            commands::rec_import_open,
            commands::rec_import_preview,
            commands::rec_import_commit,
            commands::rec_import_cancel,
            commands::import_batches,
            commands::import_undo,
            support::support_info,
            support::support_open,
            #[cfg(desktop)]
            update::update_check,
            #[cfg(desktop)]
            update::update_install,
        ])
        .run(tauri::generate_context!())
        .expect("보듬일지를 시작하지 못했습니다");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn status_reports_version_and_open_error_code() {
        let db = AppDb {
            conn: Mutex::new(None),
            open_error: Mutex::new(Some(OpenError::DbOtherAccount)),
        };
        let s = status_of(&db);
        assert_eq!(s.version, env!("CARGO_PKG_VERSION"));
        assert!(!s.initialized);
        assert!(!s.has_students);
        assert!(!s.has_records);
        assert!(!s.storage_ready);
        let json = serde_json::to_value(&s).unwrap();
        assert_eq!(json["open_error"], "DB_OTHER_ACCOUNT");
    }
}
