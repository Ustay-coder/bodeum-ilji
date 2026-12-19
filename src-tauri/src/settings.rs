//! 앱 설정 값 (app_setting 표): 결재란 (FR-E05), 백업 알림 (FR-F).

use rusqlite::{Connection, OptionalExtension};
use serde::{Deserialize, Serialize};

use crate::app_error::{AppError, AppResult};
use crate::students::clean_name;

pub fn get(conn: &Connection, key: &str) -> AppResult<Option<String>> {
    Ok(conn
        .query_row("SELECT value FROM app_setting WHERE key = ?1", [key], |r| {
            r.get(0)
        })
        .optional()?)
}

pub fn set(conn: &Connection, key: &str, value: &str) -> AppResult<()> {
    conn.execute(
        "INSERT INTO app_setting (key, value) VALUES (?1, ?2)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        (key, value),
    )?;
    Ok(())
}

/// 인쇄 첫 쪽 오른쪽 위 결재란. 처음 설치하면 켜져 있고 칸은 "담당 · 부장" (12-19 김지안)
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Approval {
    pub on: bool,
    pub labels: Vec<String>,
}

pub const APPROVAL_DEFAULT: [&str; 2] = ["담당", "부장"];

pub fn approval(conn: &Connection) -> AppResult<Approval> {
    let on = get(conn, "approval_on")?.is_none_or(|v| v == "1");
    let labels = get(conn, "approval_labels")?
        .and_then(|v| serde_json::from_str::<Vec<String>>(&v).ok())
        .filter(|l| l.len() == 2)
        .unwrap_or_else(|| APPROVAL_DEFAULT.map(String::from).to_vec());
    Ok(Approval { on, labels })
}

/// 칸 이름은 두 칸, 1~6자
pub fn set_approval(conn: &Connection, a: &Approval) -> AppResult<Approval> {
    let labels: Vec<String> = a.labels.iter().map(|l| clean_name(l)).collect();
    if labels.len() != 2 || labels.iter().any(|l| !(1..=6).contains(&l.chars().count())) {
        return Err(AppError::Validation { field: "labels" });
    }
    set(conn, "approval_on", if a.on { "1" } else { "0" })?;
    set(
        conn,
        "approval_labels",
        &serde_json::to_string(&labels).map_err(|_| AppError::Storage)?,
    )?;
    approval(conn)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::students::tests::db;

    #[test]
    fn approval_is_on_by_default_and_round_trips() {
        let c = db();
        let a = approval(&c).unwrap();
        assert!(a.on);
        assert_eq!(a.labels, ["담당", "부장"]);
        let b = set_approval(
            &c,
            &Approval {
                on: false,
                labels: vec![" 담당 ".into(), "교감".into()],
            },
        )
        .unwrap();
        assert_eq!(
            b,
            Approval {
                on: false,
                labels: vec!["담당".into(), "교감".into()]
            }
        );
        assert!(
            set_approval(
                &c,
                &Approval {
                    on: true,
                    labels: vec!["".into(), "부장".into()]
                }
            )
            .is_err()
        );
        assert!(
            set_approval(
                &c,
                &Approval {
                    on: true,
                    labels: vec!["일곱글자넘는칸".into(), "부장".into()]
                }
            )
            .is_err()
        );
    }
}
