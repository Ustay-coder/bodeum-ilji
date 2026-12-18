//! 보듬일지 앱 셸.
//!
//! S1 범위: 창 하나, 앱 하나만 실행, 상태 확인 명령 하나.
//! DB(SQLCipher)·DPAPI 키는 S2에서 붙인다. Tech Spec G 참고.

use serde::Serialize;

/// 화면이 앱 상태를 확인할 때 받는 값 (Tech Spec G `app_status`).
/// S1에서는 DB가 없으므로 `initialized`는 항상 false.
#[derive(Debug, Serialize, PartialEq, Eq)]
pub struct AppStatus {
    pub version: &'static str,
    pub initialized: bool,
}

pub fn current_status() -> AppStatus {
    AppStatus {
        version: env!("CARGO_PKG_VERSION"),
        initialized: false,
    }
}

#[tauri::command]
fn app_status() -> AppStatus {
    current_status()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();

    // 앱을 하나만 실행해 DB 동시 쓰기를 막는다 (Tech Spec T6).
    // 두 번째 실행은 이미 열린 창을 앞으로 가져온다.
    #[cfg(desktop)]
    let builder = builder.plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
        use tauri::Manager;
        if let Some(window) = app.get_webview_window("main") {
            let _ = window.unminimize();
            let _ = window.set_focus();
        }
    }));

    builder
        .invoke_handler(tauri::generate_handler![app_status])
        .run(tauri::generate_context!())
        .expect("보듬일지를 시작하지 못했습니다");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn status_reports_package_version_and_no_db_yet() {
        let s = current_status();
        assert_eq!(s.version, env!("CARGO_PKG_VERSION"));
        assert!(!s.initialized);
    }
}
