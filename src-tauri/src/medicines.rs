//! 약품 현황 (PRD FR-H, UI-10). 상담 기록의 조치와는 잇지 않는다 (수불부 아님).
//!
//! 이름과 단위가 같으면 같은 약품이다. 엑셀로 가져올 때 이미 있는 약품은 파일 수량으로 바꾸거나
//! 지금 수량을 그대로 둔다 (12-19 김지안: 기본은 파일 수량으로 바꾸기).

use std::collections::BTreeMap;
use std::path::Path;

use rusqlite::{Connection, OptionalExtension, TransactionBehavior};
use rust_xlsxwriter::{Format, FormatAlign, FormatBorder, Workbook};
use serde::{Deserialize, Serialize};

use crate::app_error::{AppError, AppResult};
use crate::roster_import::{Column, Sheet, columns_of, header_row_by, norm, parse_int};
use crate::students::{clean_name, now_ms};

pub const MAX_QTY: i64 = 999_999;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Medicine {
    pub id: i64,
    pub name: String,
    pub unit: String,
    pub purchased: i64,
    pub on_hand: i64,
    pub memo: String,
    /// 유통기한 "YYYY-MM-DD" (FR-J01). 없으면 None
    pub expires_on: Option<String>,
    pub updated_at: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
pub struct MedicineInput {
    pub name: String,
    #[serde(default)]
    pub unit: String,
    #[serde(default)]
    pub purchased: i64,
    #[serde(default)]
    pub on_hand: i64,
    #[serde(default)]
    pub memo: String,
    #[serde(default)]
    pub expires_on: Option<String>,
}

fn clean(input: &MedicineInput) -> AppResult<MedicineInput> {
    let name = clean_name(&input.name);
    let unit = clean_name(&input.unit);
    let memo = input.memo.trim().to_string();
    let expires_on = match input.expires_on.as_deref().map(str::trim) {
        None | Some("") => None,
        Some(v) => Some(parse_date(v).ok_or(AppError::Validation {
            field: "expires_on",
        })?),
    };
    let checks: [(&'static str, bool); 5] = [
        ("name", (1..=50).contains(&name.chars().count())),
        ("unit", unit.chars().count() <= 10),
        ("purchased", (0..=MAX_QTY).contains(&input.purchased)),
        ("on_hand", (0..=MAX_QTY).contains(&input.on_hand)),
        ("memo", memo.chars().count() <= 200),
    ];
    if let Some((field, _)) = checks.iter().find(|(_, ok)| !ok) {
        return Err(AppError::Validation { field });
    }
    Ok(MedicineInput {
        name,
        unit,
        memo,
        expires_on,
        ..input.clone()
    })
}

fn leap(y: i64) -> bool {
    (y % 4 == 0 && y % 100 != 0) || y % 400 == 0
}

fn month_days(y: i64, m: i64) -> i64 {
    match m {
        2 if leap(y) => 29,
        2 => 28,
        4 | 6 | 9 | 11 => 30,
        _ => 31,
    }
}

/// 유통기한 글자를 "YYYY-MM-DD"로. 받는 꼴: 2027-03-31, 2027.3.31, 2027/3/31, 2027. 3. 31., 20270331,
/// 27.3.31(두 자리 해 = 2000년대), 달까지만 쓴 2027-03·2027.3(그 달 마지막 날). 아니면 None
pub fn parse_date(v: &str) -> Option<String> {
    let v = v.trim().trim_end_matches('.');
    // 엑셀 날짜 칸은 "2027-03-31" 또는 "2027-03-31 00:00"으로 읽힌다 (roster_import::cell_text)
    let v = v
        .split(' ')
        .next()
        .filter(|d| d.len() >= 8 && v.contains(':'))
        .unwrap_or(v);
    let parts: Vec<&str> = if v.len() == 8 && v.chars().all(|c| c.is_ascii_digit()) {
        vec![&v[0..4], &v[4..6], &v[6..8]]
    } else {
        v.split(['-', '.', '/'])
            .map(str::trim)
            .filter(|p| !p.is_empty())
            .collect()
    };
    if !(2..=3).contains(&parts.len())
        || parts
            .iter()
            .any(|p| !p.chars().all(|c| c.is_ascii_digit()) || p.len() > 4)
    {
        return None;
    }
    let mut y: i64 = parts[0].parse().ok()?;
    if parts[0].len() == 2 {
        y += 2000;
    } else if parts[0].len() != 4 {
        return None;
    }
    let m: i64 = parts[1].parse().ok()?;
    if !(2000..=2100).contains(&y) || !(1..=12).contains(&m) {
        return None;
    }
    let d: i64 = match parts.get(2) {
        Some(p) => p.parse().ok()?,
        None => month_days(y, m),
    };
    if !(1..=month_days(y, m)).contains(&d) {
        return None;
    }
    Some(format!("{y:04}-{m:02}-{d:02}"))
}

const COLS: &str = "id, name, unit, purchased, on_hand, memo, expires_on, updated_at";

fn row(r: &rusqlite::Row<'_>) -> rusqlite::Result<Medicine> {
    Ok(Medicine {
        id: r.get(0)?,
        name: r.get(1)?,
        unit: r.get(2)?,
        purchased: r.get(3)?,
        on_hand: r.get(4)?,
        memo: r.get(5)?,
        expires_on: r.get(6)?,
        updated_at: r.get(7)?,
    })
}

/// 약품 이름순 (화면이 10가지씩 나눠 보여 준다)
pub fn list(conn: &Connection) -> AppResult<Vec<Medicine>> {
    let mut stmt = conn.prepare(&format!(
        "SELECT {COLS} FROM medicine ORDER BY name, unit, id"
    ))?;
    let rows = stmt.query_map([], row)?;
    Ok(rows.collect::<Result<_, _>>()?)
}

pub fn get(conn: &Connection, id: i64) -> AppResult<Medicine> {
    conn.query_row(
        &format!("SELECT {COLS} FROM medicine WHERE id = ?1"),
        [id],
        row,
    )
    .optional()?
    .ok_or(AppError::NotFound)
}

fn find(conn: &Connection, name: &str, unit: &str) -> AppResult<Option<i64>> {
    Ok(conn
        .query_row(
            "SELECT id FROM medicine WHERE name = ?1 AND unit = ?2",
            (name, unit),
            |r| r.get(0),
        )
        .optional()?)
}

pub fn create(conn: &Connection, input: &MedicineInput) -> AppResult<Medicine> {
    let m = clean(input)?;
    if find(conn, &m.name, &m.unit)?.is_some() {
        return Err(AppError::DuplicateName);
    }
    let now = now_ms();
    conn.execute(
        "INSERT INTO medicine (name, unit, purchased, on_hand, memo, expires_on, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?7)",
        (&m.name, &m.unit, m.purchased, m.on_hand, &m.memo, &m.expires_on, now),
    )?;
    get(conn, conn.last_insert_rowid())
}

pub fn update(conn: &Connection, id: i64, input: &MedicineInput) -> AppResult<Medicine> {
    let m = clean(input)?;
    get(conn, id)?;
    if find(conn, &m.name, &m.unit)?.is_some_and(|other| other != id) {
        return Err(AppError::DuplicateName);
    }
    conn.execute(
        "UPDATE medicine SET name = ?1, unit = ?2, purchased = ?3, on_hand = ?4, memo = ?5, expires_on = ?6,
           updated_at = ?7
         WHERE id = ?8",
        (&m.name, &m.unit, m.purchased, m.on_hand, &m.memo, &m.expires_on, now_ms(), id),
    )?;
    get(conn, id)
}

/// 약품 지우기 (확인 창 뒤). 상담 기록과 잇지 않아 다른 것은 바뀌지 않는다.
pub fn delete(conn: &Connection, id: i64) -> AppResult<()> {
    if conn.execute("DELETE FROM medicine WHERE id = ?1", [id])? == 0 {
        return Err(AppError::NotFound);
    }
    Ok(())
}

// ---------- 엑셀로 가져오기 (① 파일 ② 열 확인 ③ 확인) ----------

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct MedMapping {
    pub name: Option<usize>,
    pub unit: Option<usize>,
    pub purchased: Option<usize>,
    pub on_hand: Option<usize>,
    pub memo: Option<usize>,
    #[serde(default)]
    pub expires: Option<usize>,
}

const H_NAME: &[&str] = &[
    "약품명",
    "약품",
    "품명",
    "약품이름",
    "이름",
    "품목",
    "품목명",
];
const H_UNIT: &[&str] = &["단위", "규격"];
const H_BUY: &[&str] = &["구입수량", "구입량", "구입", "입고수량", "입고"];
const H_HAVE: &[&str] = &[
    "보유수량",
    "보유량",
    "보유",
    "재고",
    "재고수량",
    "현재수량",
    "잔량",
];
const H_MEMO: &[&str] = &["비고", "효능", "용도", "메모", "효능·효과", "효능효과"];
const H_EXP: &[&str] = &[
    "유통기한",
    "사용기한",
    "유효기간",
    "유효기한",
    "사용기간",
    "유통기간",
];

fn header_field(h: &str) -> Option<usize> {
    let h = norm(h);
    [H_NAME, H_UNIT, H_BUY, H_HAVE, H_MEMO, H_EXP]
        .iter()
        .position(|w| w.contains(&h.as_str()))
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct MedOpened {
    pub file_name: String,
    pub row_count: usize,
    pub columns: Vec<Column>,
    pub suggested: MedMapping,
}

#[derive(Debug, Clone)]
pub struct MedSession {
    pub sheet: Sheet,
    pub data_start: usize,
}

pub fn open(sheet: Sheet, file_name: String) -> (MedOpened, MedSession) {
    let header = header_row_by(&sheet, 1, |h| header_field(h).is_some());
    let start = header.map_or(0, |h| h + 1);
    let mut m = MedMapping::default();
    if let Some(h) = header {
        for (col, text) in sheet.rows[h].iter().enumerate() {
            let slot = match header_field(text) {
                Some(0) => &mut m.name,
                Some(1) => &mut m.unit,
                Some(2) => &mut m.purchased,
                Some(3) => &mut m.on_hand,
                Some(4) => &mut m.memo,
                Some(5) => &mut m.expires,
                _ => continue,
            };
            if slot.is_none() {
                *slot = Some(col);
            }
        }
    }
    let (columns, row_count) = columns_of(&sheet, start);
    (
        MedOpened {
            file_name,
            row_count,
            columns,
            suggested: m,
        },
        MedSession {
            sheet,
            data_start: start,
        },
    )
}

/// 파일에서 읽은 약품들. 약품명이 없거나 수량이 숫자가 아닌 줄은 건너뛴다 (건너뛴 줄 수).
/// 유통기한을 읽지 못한 줄은 약품은 넣고 유통기한만 비운다 (그런 줄 수).
/// 파일 안에서 이름·단위가 같은 줄은 뒤의 것을 쓴다.
pub fn rows(session: &MedSession, m: &MedMapping) -> AppResult<(Vec<MedicineInput>, usize, usize)> {
    let nm = m.name.ok_or(AppError::Validation { field: "mapping" })?;
    let mut out: Vec<MedicineInput> = Vec::new();
    let mut at: BTreeMap<(String, String), usize> = BTreeMap::new();
    let mut skipped = 0;
    let mut bad_expiry = 0;
    for r in session.sheet.rows.iter().skip(session.data_start) {
        if r.iter().all(|v| v.is_empty()) {
            continue;
        }
        let get = |i: Option<usize>| i.and_then(|i| r.get(i)).map(String::as_str).unwrap_or("");
        let qty = |i: Option<usize>| -> Option<i64> {
            let v = get(i).replace(',', "");
            if v.trim().is_empty() {
                Some(0)
            } else {
                parse_int(&v)
            }
        };
        let (Some(purchased), Some(on_hand)) = (qty(m.purchased), qty(m.on_hand)) else {
            skipped += 1;
            continue;
        };
        let memo: String = get(m.memo).chars().take(200).collect();
        let exp_text = get(m.expires).trim();
        let expires_on = parse_date(exp_text);
        let input = MedicineInput {
            name: get(Some(nm)).to_string(),
            unit: get(m.unit).chars().take(10).collect(),
            purchased,
            on_hand,
            memo,
            expires_on: expires_on.clone(),
        };
        let Ok(valid) = clean(&input) else {
            skipped += 1;
            continue;
        };
        if expires_on.is_none() && !exp_text.is_empty() {
            bad_expiry += 1;
        }
        let key = (valid.name.clone(), valid.unit.clone());
        match at.get(&key) {
            Some(&i) => out[i] = valid,
            None => {
                at.insert(key, out.len());
                out.push(valid);
            }
        }
    }
    Ok((out, skipped, bad_expiry))
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct MedPlan {
    pub fresh: usize,
    pub existing: usize,
    pub skipped: usize,
    /// 유통기한을 읽지 못해 비워 둘 약품 수
    #[serde(default)]
    pub bad_expiry: usize,
}

pub fn plan(conn: &Connection, session: &MedSession, m: &MedMapping) -> AppResult<MedPlan> {
    let (list, skipped, bad_expiry) = rows(session, m)?;
    let mut existing = 0;
    for x in &list {
        if find(conn, &x.name, &x.unit)?.is_some() {
            existing += 1;
        }
    }
    Ok(MedPlan {
        fresh: list.len() - existing,
        existing,
        skipped,
        bad_expiry,
    })
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct MedCommit {
    pub created: usize,
    pub updated: usize,
}

/// 한 트랜잭션으로 가져온다. replace가 true면 이미 있는 약품의 수량(과 비어 있지 않은 비고·유통기한)을 파일 값으로 바꾼다.
pub fn commit(
    conn: &mut Connection,
    session: &MedSession,
    m: &MedMapping,
    replace: bool,
) -> AppResult<MedCommit> {
    let (list, _, _) = rows(session, m)?;
    let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let now = now_ms();
    let mut r = MedCommit {
        created: 0,
        updated: 0,
    };
    for x in &list {
        match find(&tx, &x.name, &x.unit)? {
            Some(id) if replace => {
                tx.execute(
                    "UPDATE medicine SET purchased = ?1, on_hand = ?2,
                       memo = CASE WHEN ?3 = '' THEN memo ELSE ?3 END,
                       expires_on = coalesce(?4, expires_on), updated_at = ?5 WHERE id = ?6",
                    (x.purchased, x.on_hand, &x.memo, &x.expires_on, now, id),
                )?;
                r.updated += 1;
            }
            Some(_) => {}
            None => {
                tx.execute(
                    "INSERT INTO medicine (name, unit, purchased, on_hand, memo, expires_on, created_at, updated_at)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?7)",
                    (&x.name, &x.unit, x.purchased, x.on_hand, &x.memo, &x.expires_on, now),
                )?;
                r.created += 1;
            }
        }
    }
    tx.commit()?;
    Ok(r)
}

// ---------- 엑셀로 내보내기, 서식 파일 ----------

const HEADERS: [(&str, f64); 6] = [
    ("약품명", 28.0),
    ("단위", 8.0),
    ("구입 수량", 10.0),
    ("보유 수량", 10.0),
    ("유통기한", 12.0),
    ("비고", 30.0),
];

fn check_path(path: &Path) -> AppResult<()> {
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(str::to_ascii_lowercase);
    if ext.as_deref() != Some("xlsx") || !path.is_absolute() {
        return Err(AppError::Validation { field: "path" });
    }
    Ok(())
}

fn book(list: &[Medicine]) -> Result<Workbook, rust_xlsxwriter::XlsxError> {
    let mut wb = Workbook::new();
    let head = Format::new()
        .set_bold()
        .set_background_color("EEECF8")
        .set_border_bottom(FormatBorder::Thin)
        .set_align(FormatAlign::VerticalCenter);
    let ws = wb.add_worksheet();
    ws.set_name("약품 현황")?;
    for (c, (h, w)) in HEADERS.iter().enumerate() {
        ws.write_string_with_format(0, c as u16, *h, &head)?;
        ws.set_column_width(c as u16, *w)?;
    }
    for (i, m) in list.iter().enumerate() {
        let r = i as u32 + 1;
        ws.write_string(r, 0, &m.name)?;
        ws.write_string(r, 1, &m.unit)?;
        ws.write_number(r, 2, m.purchased as f64)?;
        ws.write_number(r, 3, m.on_hand as f64)?;
        ws.write_string(r, 4, m.expires_on.as_deref().unwrap_or(""))?;
        ws.write_string(r, 5, &m.memo)?;
    }
    ws.set_freeze_panes(1, 0)?;
    Ok(wb)
}

/// 약품 현황을 엑셀로 저장하고 가짓수를 돌려준다
pub fn export(conn: &Connection, path: &Path) -> AppResult<usize> {
    check_path(path)?;
    let list = list(conn)?;
    let mut wb = book(&list).map_err(|_| AppError::FileUnwritable)?;
    wb.save(path).map_err(|_| AppError::FileUnwritable)?;
    Ok(list.len())
}

/// 빈 서식 파일 (제목 줄만)
pub fn template(path: &Path) -> AppResult<()> {
    check_path(path)?;
    let mut wb = book(&[]).map_err(|_| AppError::FileUnwritable)?;
    wb.save(path).map_err(|_| AppError::FileUnwritable)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::students::tests::db;

    fn inp(name: &str, unit: &str, buy: i64, have: i64) -> MedicineInput {
        MedicineInput {
            name: name.into(),
            unit: unit.into(),
            purchased: buy,
            on_hand: have,
            memo: String::new(),
            expires_on: None,
        }
    }

    fn sheet(rows: &[&[&str]]) -> Sheet {
        Sheet {
            rows: rows
                .iter()
                .map(|r| r.iter().map(|s| s.to_string()).collect())
                .collect(),
        }
    }

    #[test]
    fn add_edit_delete_and_same_name_unit_is_one() {
        let c = db();
        let a = create(&c, &inp(" 가상정 500mg ", "정", 200, 124)).unwrap();
        assert_eq!(a.name, "가상정 500mg");
        assert_eq!(
            create(&c, &inp("가상정 500mg", "정", 1, 1)).unwrap_err(),
            AppError::DuplicateName
        );
        // 단위가 다르면 다른 약품
        let b = create(&c, &inp("가상정 500mg", "병", 1, 1)).unwrap();
        assert_eq!(
            update(&c, b.id, &inp("가상정 500mg", "정", 1, 1)).unwrap_err(),
            AppError::DuplicateName
        );
        assert_eq!(
            update(&c, a.id, &inp("가상정 500mg", "정", 200, 5))
                .unwrap()
                .on_hand,
            5
        );
        assert_eq!(
            create(&c, &inp("가", "", -1, 0)).unwrap_err(),
            AppError::Validation { field: "purchased" }
        );
        delete(&c, b.id).unwrap();
        assert_eq!(list(&c).unwrap().len(), 1);
        assert_eq!(delete(&c, b.id).unwrap_err(), AppError::NotFound);
    }

    #[test]
    fn import_reads_headers_skips_bad_rows_and_replaces_by_default() {
        let mut c = db();
        create(&c, &inp("가상정", "정", 100, 10)).unwrap();
        let s = sheet(&[
            &["약품 현황", "", "", "", ""],
            &["약품명", "단위", "구입 수량", "보유 수량", "비고"],
            &["가상정", "정", "200", "150", "해열"],
            &["가상연고", "개", "1,000", "", ""],
            &["", "개", "1", "1", ""],
            &["가상물약", "병", "많음", "1", ""],
            &["가상연고", "개", "20", "8", "상처"],
        ]);
        let (o, session) = open(s, "약품.xlsx".into());
        assert_eq!(
            o.suggested,
            MedMapping {
                name: Some(0),
                unit: Some(1),
                purchased: Some(2),
                on_hand: Some(3),
                memo: Some(4),
                expires: None,
            }
        );
        let p = plan(&c, &session, &o.suggested).unwrap();
        assert_eq!(
            p,
            MedPlan {
                fresh: 1,
                existing: 1,
                skipped: 2,
                bad_expiry: 0,
            },
            "이름 없는 줄, 수량이 숫자가 아닌 줄"
        );
        // 지금 수량 그대로
        let r = commit(&mut c, &session, &o.suggested, false).unwrap();
        assert_eq!(
            r,
            MedCommit {
                created: 1,
                updated: 0
            }
        );
        let all = list(&c).unwrap();
        assert_eq!(all.iter().find(|m| m.name == "가상정").unwrap().on_hand, 10);
        assert_eq!(
            all.iter().find(|m| m.name == "가상연고").unwrap().purchased,
            20,
            "파일 안 같은 약품은 뒤의 것"
        );
        // 파일 수량으로 바꾸기
        let r = commit(&mut c, &session, &o.suggested, true).unwrap();
        assert_eq!(
            r,
            MedCommit {
                created: 0,
                updated: 2
            }
        );
        let x = list(&c)
            .unwrap()
            .into_iter()
            .find(|m| m.name == "가상정")
            .unwrap();
        assert_eq!(
            (x.purchased, x.on_hand, x.memo.as_str()),
            (200, 150, "해열")
        );
    }

    #[test]
    fn expiry_dates_are_read_in_common_forms() {
        assert_eq!(parse_date("2027-03-31").as_deref(), Some("2027-03-31"));
        assert_eq!(parse_date("2027.3.1").as_deref(), Some("2027-03-01"));
        assert_eq!(parse_date("2027. 3. 1.").as_deref(), Some("2027-03-01"));
        assert_eq!(parse_date("2027/12/5").as_deref(), Some("2027-12-05"));
        assert_eq!(parse_date("20280229").as_deref(), Some("2028-02-29"));
        assert_eq!(parse_date("27.3.31").as_deref(), Some("2027-03-31"));
        assert_eq!(
            parse_date("2027-02").as_deref(),
            Some("2027-02-28"),
            "달까지만 쓰면 그 달 마지막 날"
        );
        assert_eq!(
            parse_date("2027-03-31 00:00").as_deref(),
            Some("2027-03-31")
        );
        assert_eq!(parse_date("2027-02-29"), None);
        assert_eq!(parse_date("내년"), None);
        assert_eq!(parse_date("2027-13-01"), None);
    }

    #[test]
    fn expiry_is_saved_imported_and_exported() {
        let mut c = db();
        let mut x = inp("가상정", "정", 10, 10);
        x.expires_on = Some("2027.3.31".into());
        let a = create(&c, &x).unwrap();
        assert_eq!(a.expires_on.as_deref(), Some("2027-03-31"));
        x.expires_on = Some("  ".into());
        assert_eq!(update(&c, a.id, &x).unwrap().expires_on, None);
        x.expires_on = Some("언젠가".into());
        assert_eq!(
            update(&c, a.id, &x).unwrap_err(),
            AppError::Validation {
                field: "expires_on"
            }
        );
        let s = sheet(&[
            &["약품명", "단위", "보유 수량", "유통기한"],
            &["가상정", "정", "5", "2028-01-31"],
            &["가상시럽", "병", "1", "모름"],
            &["가상밴드", "개", "1", ""],
        ]);
        let (o, session) = open(s, "약품.xlsx".into());
        assert_eq!(o.suggested.expires, Some(3));
        let p = plan(&c, &session, &o.suggested).unwrap();
        assert_eq!((p.fresh, p.existing, p.bad_expiry), (2, 1, 1));
        commit(&mut c, &session, &o.suggested, true).unwrap();
        let all = list(&c).unwrap();
        let e = |n: &str| all.iter().find(|m| m.name == n).unwrap().expires_on.clone();
        assert_eq!(e("가상정").as_deref(), Some("2028-01-31"));
        assert_eq!(e("가상시럽"), None);
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("약품.xlsx");
        export(&c, &path).unwrap();
        let rows = crate::roster_import::read_file(&path).unwrap().rows;
        assert_eq!(rows[0][4], "유통기한");
        assert!(
            rows.iter()
                .any(|r| r[0] == "가상정" && r[4] == "2028-01-31")
        );
    }

    #[test]
    fn export_and_template_write_xlsx() {
        let c = db();
        create(&c, &inp("=가상", "정", 1, 2)).unwrap();
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path().join("약품.xlsx");
        assert_eq!(export(&c, &p).unwrap(), 1);
        let sheet = crate::roster_import::read_file(&p).unwrap();
        assert_eq!(sheet.rows[1], vec!["=가상", "정", "1", "2", "", ""]);
        let t = dir.path().join("서식.xlsx");
        template(&t).unwrap();
        assert_eq!(crate::roster_import::read_file(&t).unwrap().rows.len(), 1);
        assert!(export(&c, &dir.path().join("x.csv")).is_err());
    }
}
