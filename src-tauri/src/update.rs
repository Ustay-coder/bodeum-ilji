//! 앱 자동 업데이트 (12-20 김지안 승인).
//!
//! 앱이 켜질 때 한 번, 공개 릴리스 저장소의 latest.json을 받아 새 버전이 있는지 본다.
//! 밖으로 나가는 연결은 이것뿐이며, 주소는 tauri.conf.json `plugins.updater.endpoints` 한 곳에만 둔다
//! (scripts/offline-check.mjs가 확인). 학생·상담 정보는 보내지 않는다. 요청에는 앱 버전과 OS만 실린다.
//!
//! 설치 파일은 업데이트 서명 키로 서명돼 있어야 하고, 서명이 맞지 않으면 설치하지 않는다.
//! Windows에서는 설치 프로그램을 띄우고 앱이 끝나며, 설치가 끝나면 앱이 다시 켜진다.
//! 데이터 폴더(%LOCALAPPDATA%\kr.bodeum.ilji)는 설치 프로그램이 건드리지 않는다.

use std::sync::Mutex;
use std::time::Duration;

use serde::Serialize;
use tauri::{AppHandle, Manager, State, ipc::Channel};
use tauri_plugin_updater::{Update, UpdaterExt};

use crate::AppDb;

/// 확인한 새 버전. 설치할 때 다시 받지 않도록 둔다.
#[derive(Default)]
pub struct PendingUpdate(pub Mutex<Option<Update>>);

/// 화면에 알려 줄 새 버전 정보
#[derive(Debug, Serialize, PartialEq, Eq)]
pub struct UpdateInfo {
    pub version: String,
    pub current_version: String,
    /// 릴리스에 적은 바뀐 점 (없으면 null)
    pub notes: Option<String>,
}

/// 설치 중 진행률 (화면 막대)
#[derive(Debug, Clone, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum UpdateProgress {
    Downloading { done: u64, total: Option<u64> },
    Installing,
}

/// 업데이트가 실패한 이유 코드. 화면은 "다음에 켤 때 다시 확인해요"만 보여 준다.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, thiserror::Error)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum UpdateError {
    #[error("확인한 업데이트 없음")]
    NoUpdate,
    #[error("업데이트 받기·설치 실패")]
    Failed,
}

/// 업데이트 서명 공개 키가 들어 있는지. 키를 넣기 전 빌드에서는 확인하지 않는다.
pub fn configured(pubkey: &str) -> bool {
    !pubkey.trim().is_empty()
}

fn pubkey_of(app: &AppHandle) -> String {
    app.config()
        .plugins
        .0
        .get("updater")
        .and_then(|u| u.get("pubkey"))
        .and_then(|k| k.as_str())
        .unwrap_or_default()
        .to_owned()
}

/// 새 버전이 있으면 알려 준다. 인터넷이 안 되거나 릴리스가 없으면 조용히 None.
#[tauri::command]
pub async fn update_check(
    app: AppHandle,
    pending: State<'_, PendingUpdate>,
) -> Result<Option<UpdateInfo>, UpdateError> {
    // 개발 실행(tauri dev)에서는 확인하지 않는다. BODEUM_NO_UPDATE_CHECK가 있으면 끈다(학교 사정으로 막아야 할 때)
    if cfg!(debug_assertions) || std::env::var_os("BODEUM_NO_UPDATE_CHECK").is_some() {
        return Ok(None);
    }
    if !configured(&pubkey_of(&app)) {
        return Ok(None);
    }
    let handle = app.clone();
    let built = app
        .updater_builder()
        .timeout(Duration::from_secs(15))
        // 설치 프로그램을 띄우고 앱이 끝나기 직전에 DB 연결을 닫아 쓰던 내용을 디스크에 남긴다
        .on_before_exit(move || {
            if let Some(db) = handle.try_state::<AppDb>()
                && let Ok(mut c) = db.conn.lock()
            {
                c.take();
            }
        })
        .build();
    let found = match built {
        Ok(u) => u.check().await.ok().flatten(),
        Err(_) => None,
    };
    let info = found.as_ref().map(|u| UpdateInfo {
        version: u.version.clone(),
        current_version: u.current_version.clone(),
        notes: u.body.clone().filter(|b| !b.trim().is_empty()),
    });
    if let Ok(mut p) = pending.0.lock() {
        *p = found;
    }
    Ok(info)
}

/// 확인해 둔 새 버전을 받아 서명을 확인하고 설치한다. Windows에서는 성공하면 앱이 끝난다.
#[tauri::command]
pub async fn update_install(
    app: AppHandle,
    pending: State<'_, PendingUpdate>,
    on_progress: Channel<UpdateProgress>,
) -> Result<(), UpdateError> {
    let update = pending
        .0
        .lock()
        .ok()
        .and_then(|mut p| p.take())
        .ok_or(UpdateError::NoUpdate)?;
    let mut done: u64 = 0;
    let bytes = update
        .download(
            |chunk, total| {
                done += chunk as u64;
                let _ = on_progress.send(UpdateProgress::Downloading { done, total });
            },
            || {
                let _ = on_progress.send(UpdateProgress::Installing);
            },
        )
        .await
        .map_err(|_| UpdateError::Failed)?;
    update.install(bytes).map_err(|_| UpdateError::Failed)?;
    // Windows가 아니면 여기로 온다 (macOS·Linux는 다시 켜야 함)
    app.restart();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn empty_pubkey_means_not_configured() {
        assert!(!configured(""));
        assert!(!configured("  "));
        assert!(configured("dW50cnVzdGVk"));
    }

    #[test]
    fn progress_and_error_json_shape() {
        let p = serde_json::to_value(UpdateProgress::Downloading {
            done: 5,
            total: Some(10),
        })
        .unwrap();
        assert_eq!(p["kind"], "downloading");
        assert_eq!(p["done"], 5);
        assert_eq!(
            serde_json::to_value(UpdateProgress::Installing).unwrap()["kind"],
            "installing"
        );
        assert_eq!(serde_json::to_value(UpdateError::Failed).unwrap(), "FAILED");
    }
}
