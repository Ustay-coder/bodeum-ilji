//! 보듬일지 앱 셸.
//!
//! S1: 창 하나, 앱 하나만 실행, 상태 확인 명령.
//! S2: 시작할 때 암호화 DB(SQLCipher)와 DPAPI 키를 열거나 처음 만든다.
//! S3: 스키마 v1과 기본 분류·조치 목록, 학년도 규칙.
//! Tech Spec C, E, G 참고.

pub mod db;
pub mod error;
pub mod schema;
pub mod school_year;
pub mod secure;
pub mod storage;

use std::sync::Mutex;

use rusqlite::Connection;
use serde::Serialize;
use tauri::Manager;

use crate::error::OpenError;

/// 앱이 하나만 쓰는 DB 연결 (T5). 열지 못했으면 이유를 함께 둔다.
pub struct AppDb {
    pub conn: Mutex<Option<Connection>>,
    pub open_error: Option<OpenError>,
}

/// 화면이 앱 상태를 확인할 때 받는 값 (Tech Spec G `app_status`).
#[derive(Debug, Serialize, PartialEq, Eq)]
pub struct AppStatus {
    pub version: &'static str,
    /// 처음 설정(학교명)을 마쳤는지. 설정 화면은 S3 이후라 지금은 항상 false.
    pub initialized: bool,
    /// 암호화 저장소가 열렸는지
    pub storage_ready: bool,
    /// 열지 못한 이유 코드 (예: DB_OTHER_ACCOUNT)
    pub open_error: Option<OpenError>,
}

pub fn status_of(db: &AppDb) -> AppStatus {
    let ready = db.conn.lock().map(|c| c.is_some()).unwrap_or(false);
    AppStatus {
        version: env!("CARGO_PKG_VERSION"),
        initialized: false,
        storage_ready: ready,
        open_error: db.open_error,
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
        Ok(conn) => AppDb {
            conn: Mutex::new(Some(conn)),
            open_error: None,
        },
        Err(e) => AppDb {
            conn: Mutex::new(None),
            open_error: Some(e),
        },
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();

    // 앱을 하나만 실행해 DB 동시 쓰기를 막는다 (Tech Spec T6).
    // 두 번째 실행은 이미 열린 창을 앞으로 가져온다.
    #[cfg(desktop)]
    let builder = builder.plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
        if let Some(window) = app.get_webview_window("main") {
            let _ = window.unminimize();
            let _ = window.set_focus();
        }
    }));

    builder
        .setup(|app| {
            let db = open_app_db(app.handle());
            app.manage(db);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![app_status])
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
            open_error: Some(OpenError::DbOtherAccount),
        };
        let s = status_of(&db);
        assert_eq!(s.version, env!("CARGO_PKG_VERSION"));
        assert!(!s.initialized);
        assert!(!s.storage_ready);
        let json = serde_json::to_value(&s).unwrap();
        assert_eq!(json["open_error"], "DB_OTHER_ACCOUNT");
    }
}
