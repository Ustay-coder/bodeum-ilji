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

/// 약품 유통기한 알림과 약품 정보 사이트 (PRD v0.5 FR-J02, J02-1)
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct MedSettings {
    /// 유통기한 며칠 전부터 알릴지: 30(한 달 전, 기본) · 7(일주일 전) · 0(끄기)
    pub expiry_days: i64,
    /// "나중에"를 누른 날 "YYYY-MM-DD" (그날 하루 알림 줄을 숨긴다)
    pub snoozed_on: Option<String>,
    /// 약품 정보 사이트: druginfo(기본) · healthkr · nedrug
    pub drug_site: String,
}

pub const DRUG_SITES: [&str; 3] = ["druginfo", "healthkr", "nedrug"];

pub fn med_settings(conn: &Connection) -> AppResult<MedSettings> {
    let expiry_days = get(conn, "med_expiry_days")?
        .and_then(|v| v.parse().ok())
        .filter(|d| [0, 7, 30].contains(d))
        .unwrap_or(30);
    let drug_site = get(conn, "drug_site")?
        .filter(|v| DRUG_SITES.contains(&v.as_str()))
        .unwrap_or_else(|| DRUG_SITES[0].to_string());
    Ok(MedSettings {
        expiry_days,
        snoozed_on: get(conn, "med_expiry_snoozed_on")?,
        drug_site,
    })
}

pub fn set_expiry_days(conn: &Connection, days: i64) -> AppResult<MedSettings> {
    if ![0, 7, 30].contains(&days) {
        return Err(AppError::Validation { field: "days" });
    }
    set(conn, "med_expiry_days", &days.to_string())?;
    med_settings(conn)
}

/// 알림 줄 "나중에": 화면이 PC 날짜를 준다
pub fn snooze_expiry(conn: &Connection, today: &str) -> AppResult<()> {
    if crate::medicines::parse_date(today).as_deref() != Some(today) {
        return Err(AppError::Validation { field: "today" });
    }
    set(conn, "med_expiry_snoozed_on", today)
}

pub fn set_drug_site(conn: &Connection, site: &str) -> AppResult<MedSettings> {
    if !DRUG_SITES.contains(&site) {
        return Err(AppError::Validation { field: "site" });
    }
    set(conn, "drug_site", site)?;
    med_settings(conn)
}

/// 약품명 검색 주소. 사이트 주소는 여기 한 곳에만 둔다 (사이트가 주소를 바꾸면 여기만 고친다)
pub fn drug_url(site: &str, name: &str) -> AppResult<String> {
    let name = clean_name(name);
    if name.is_empty() || name.chars().count() > 50 {
        return Err(AppError::Validation { field: "name" });
    }
    let q = percent(name.as_bytes());
    // 12-21 김지안 맥 브라우저로 세 주소를 열어 확인함. 드럭인포는 검색어를 EUC-KR로 받는다 (UTF-8이면 글자가 깨져 결과 없음)
    Ok(match site {
        "healthkr" => format!("https://www.health.kr/searchResult?search_word={q}&search_flag=all"),
        "nedrug" => format!("https://nedrug.mfds.go.kr/searchDrug?searchYn=true&itemName={q}"),
        _ => {
            let (euc, _, _) = encoding_rs::EUC_KR.encode(&name);
            format!(
                "https://www.druginfo.co.kr/search2/search.aspx?q={}",
                percent(&euc)
            )
        }
    })
}

/// 주소에 넣을 글자: 영문·숫자·-_.~ 밖은 %XX (UTF-8 또는 EUC-KR 바이트 그대로)
pub(crate) fn percent(s: &[u8]) -> String {
    let mut out = String::new();
    for &b in s {
        if b.is_ascii_alphanumeric() || b"-_.~".contains(&b) {
            out.push(b as char);
        } else {
            out.push_str(&format!("%{b:02X}"));
        }
    }
    out
}

#[cfg(test)]
mod tests {

    #[test]
    fn med_settings_defaults_and_drug_urls() {
        let c = crate::students::tests::db();
        let m = med_settings(&c).unwrap();
        assert_eq!(
            (m.expiry_days, m.snoozed_on, m.drug_site.as_str()),
            (30, None, "druginfo")
        );
        assert_eq!(set_expiry_days(&c, 7).unwrap().expiry_days, 7);
        assert!(set_expiry_days(&c, 5).is_err());
        snooze_expiry(&c, "2026-12-21").unwrap();
        assert!(snooze_expiry(&c, "오늘").is_err());
        assert_eq!(
            med_settings(&c).unwrap().snoozed_on.as_deref(),
            Some("2026-12-21")
        );
        assert_eq!(set_drug_site(&c, "nedrug").unwrap().drug_site, "nedrug");
        assert!(set_drug_site(&c, "naver").is_err());
        assert_eq!(
            drug_url("druginfo", " 가상 정&").unwrap(),
            "https://www.druginfo.co.kr/search2/search.aspx?q=%B0%A1%BB%F3%20%C1%A4%26"
        );
        assert_eq!(
            drug_url("healthkr", "가상").unwrap(),
            "https://www.health.kr/searchResult?search_word=%EA%B0%80%EC%83%81&search_flag=all"
        );
        assert!(drug_url("druginfo", "  ").is_err());
    }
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
