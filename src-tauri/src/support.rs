//! 문의 창구 (유료화 계획 1단계). 연락처는 여기 한 곳에만 둔다.
//!
//! 앱이 직접 보내는 것은 없다. 누르면 PC의 메일 앱이나 브라우저가 열린다.
//! 메일 제목에는 앱 버전과 오류 코드만 넣고, 학생·상담 정보는 넣지 않는다.

use serde::Serialize;
use tauri::State;

use crate::AppDb;
use crate::app_error::{AppError, AppResult};
use crate::commands::open_in_browser;
use crate::error::OpenError;
use crate::settings::percent;

const EMAIL: &str = "developerolim@gmail.com";
/// 카카오톡 채널 주소. 바꾸면 offline-check.mjs의 예외도 함께 고친다. None이면 화면에 나오지 않는다
const KAKAO: Option<&str> = Some("https://pf.kakao.com/_xlqxkDX");

#[derive(Debug, Serialize)]
pub struct SupportInfo {
    pub email: &'static str,
    pub kakao: bool,
}

#[tauri::command]
pub fn support_info() -> SupportInfo {
    SupportInfo {
        email: EMAIL,
        kakao: KAKAO.is_some(),
    }
}

/// `to`: "email" 또는 "kakao"
#[tauri::command]
pub fn support_open(db: State<'_, AppDb>, to: String) -> AppResult<()> {
    match to.as_str() {
        "email" => {
            let error = db.open_error.lock().ok().and_then(|e| *e);
            open_in_browser(&mail_url(env!("CARGO_PKG_VERSION"), error))
        }
        "kakao" => open_in_browser(KAKAO.ok_or(AppError::NotFound)?),
        _ => Err(AppError::Validation { field: "to" }),
    }
}

fn mail_url(version: &str, error: Option<OpenError>) -> String {
    let code = error
        .and_then(|e| serde_json::to_value(e).ok())
        .and_then(|v| v.as_str().map(|s| format!(", 오류 {s}")))
        .unwrap_or_default();
    let subject = format!("보듬일지 문의 ({version}{code})");
    format!("mailto:{EMAIL}?subject={}", percent(subject.as_bytes()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn mail_subject_has_only_version_and_error_code() {
        let plain = mail_url("0.2.0", None);
        assert!(plain.starts_with("mailto:developerolim@gmail.com?subject=%EB%B3%B4"));
        assert!(plain.ends_with(&percent("문의 (0.2.0)".as_bytes())));
        assert!(
            mail_url("0.2.0", Some(OpenError::KeyMissing))
                .ends_with(&percent("오류 KEY_MISSING)".as_bytes()))
        );
    }
}
