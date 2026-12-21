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
        .on_before_exit(move || close_db(&handle))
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
    // Windows: 플러그인의 install()은 설치 프로그램을 띄우자마자 앱을 끝내는데, 앱이 다 닫히기 전에
    // 설치 프로그램이 앱을 찾으면 "닫을 권한이 부족합니다"로 설치가 취소된다 (12-21 김지안 PC에서 확인).
    // 그래서 앱이 완전히 끝난 뒤에 설치 프로그램을 띄우는 작은 대기 명령을 먼저 걸어 두고 앱을 닫는다.
    #[cfg(windows)]
    if let Ok(()) = windows::launch_after_exit(&update.version, &bytes) {
        close_db(&app);
        app.exit(0);
        return Ok(());
    }
    update.install(bytes).map_err(|_| UpdateError::Failed)?;
    // Windows가 아니면 여기로 온다 (macOS·Linux는 다시 켜야 함)
    app.restart();
}

/// 쓰던 내용을 디스크에 남기도록 DB 연결을 닫는다
fn close_db(app: &AppHandle) {
    if let Some(db) = app.try_state::<AppDb>()
        && let Ok(mut c) = db.conn.lock()
    {
        c.take();
    }
}

/// 설치 프로그램을 앱이 끝난 뒤에 띄우는 PowerShell 명령 (설치 파일 경로, 지금 앱의 프로세스 번호).
/// 60초 안에 앱이 끝나지 않아도 설치 프로그램은 띄운다 (그때는 설치 프로그램이 닫을지 묻는다).
/// /P: 진행 막대만 보이는 설치, /UPDATE: 업데이트 설치, /R: 설치 뒤 앱 다시 켜기
pub fn waiter_script(installer: &str, pid: u32) -> String {
    let path = installer.replace('\'', "''");
    format!(
        "$ErrorActionPreference='SilentlyContinue'; \
         Wait-Process -Id {pid} -Timeout 60; \
         Start-Sleep -Milliseconds 800; \
         Start-Process -FilePath '{path}' -ArgumentList '/P','/UPDATE','/R'"
    )
}

/// PowerShell -EncodedCommand 값 (UTF-16LE를 base64로). 한글 경로도 그대로 전한다
pub fn encode_command(script: &str) -> String {
    const T: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let bytes: Vec<u8> = script.encode_utf16().flat_map(u16::to_le_bytes).collect();
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for c in bytes.chunks(3) {
        let n = (u32::from(c[0]) << 16)
            | (u32::from(*c.get(1).unwrap_or(&0)) << 8)
            | u32::from(*c.get(2).unwrap_or(&0));
        for i in 0..4 {
            if i <= c.len() {
                out.push(T[((n >> (18 - 6 * i)) & 63) as usize] as char);
            } else {
                out.push('=');
            }
        }
    }
    out
}

#[cfg(windows)]
mod windows {
    use std::os::windows::process::CommandExt;
    use std::process::{Command, Stdio};

    const CREATE_NO_WINDOW: u32 = 0x0800_0000;

    /// 서명을 확인한 설치 파일을 임시 폴더에 두고, 앱이 끝나면 그것을 띄울 대기 명령을 건다
    pub fn launch_after_exit(version: &str, bytes: &[u8]) -> std::io::Result<()> {
        let safe: String = version
            .chars()
            .filter(|c| c.is_ascii_alphanumeric() || *c == '.')
            .collect();
        let path = std::env::temp_dir().join(format!("bodeum-ilji_{safe}_x64-setup.exe"));
        std::fs::write(&path, bytes)?;
        let script = super::waiter_script(&path.to_string_lossy(), std::process::id());
        let system = std::env::var("SystemRoot").unwrap_or_else(|_| "C:\\Windows".into());
        let ps = format!("{system}\\System32\\WindowsPowerShell\\v1.0\\powershell.exe");
        Command::new(ps)
            .args([
                "-NoProfile",
                "-NonInteractive",
                "-WindowStyle",
                "Hidden",
                "-EncodedCommand",
            ])
            .arg(super::encode_command(&script))
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map(|_| ())
    }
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
    fn waiter_script_quotes_path_and_waits_for_pid() {
        let s = waiter_script(
            r"C:\Users\김 O'Neil\AppData\Local\Temp\bodeum-ilji_0.1.2_x64-setup.exe",
            4321,
        );
        assert!(s.contains("Wait-Process -Id 4321 -Timeout 60"));
        assert!(s.contains(
            r"-FilePath 'C:\Users\김 O''Neil\AppData\Local\Temp\bodeum-ilji_0.1.2_x64-setup.exe'"
        ));
        assert!(s.contains("'/P','/UPDATE','/R'"));
    }

    #[test]
    fn encoded_command_is_utf16le_base64() {
        // PowerShell이 받는 값: "a" = 61 00, "가" = 00 AC
        assert_eq!(encode_command("a"), "YQA=");
        assert_eq!(encode_command("가"), "AKw=");
        assert_eq!(encode_command("abc"), "YQBiAGMA");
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
