//! 응급환자 후송 기록 (PRD v0.5 FR-J03, UI-13).
//!
//! 학생, 증상, 응급 처치, 이송(병원·방법), 다녀온 뒤 결과를 간단히 적는다. 상담 기록과 따로 둔다.
//! 학생은 명부에서 고르면 student_id와 그때의 이름·학년·반을 함께 남기고, 명부에 없으면 이름만 적는다.

use std::path::Path;

use rusqlite::{Connection, OptionalExtension};
use rust_xlsxwriter::{ExcelDateTime, Format, FormatAlign, FormatBorder, Workbook};
use serde::{Deserialize, Serialize};

use crate::app_error::{AppError, AppResult};
use crate::students::{self, clean_name, now_ms};

/// 이송 방법 고르기 (화면의 알약). 직접 적은 말도 받는다(20자)
pub const METHODS: [&str; 4] = ["119 구급차", "보호자", "교직원 차량", "기타"];

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Transport {
    pub id: i64,
    pub occurred_at: i64,
    pub student_id: Option<i64>,
    pub student_name: String,
    pub grade: Option<i64>,
    pub class_no: Option<i64>,
    pub symptom: String,
    pub first_aid: String,
    pub hospital: String,
    pub method: String,
    pub result: String,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
pub struct TransportInput {
    pub occurred_at: i64,
    /// 명부에서 고른 학생. 있으면 이름·학년·반은 명부 값을 쓴다
    #[serde(default)]
    pub student_id: Option<i64>,
    #[serde(default)]
    pub student_name: String,
    #[serde(default)]
    pub grade: Option<i64>,
    #[serde(default)]
    pub class_no: Option<i64>,
    #[serde(default)]
    pub symptom: String,
    #[serde(default)]
    pub first_aid: String,
    #[serde(default)]
    pub hospital: String,
    #[serde(default)]
    pub method: String,
    #[serde(default)]
    pub result: String,
}

fn clean(conn: &Connection, input: &TransportInput) -> AppResult<TransportInput> {
    let mut t = TransportInput {
        symptom: input.symptom.trim().to_string(),
        first_aid: input.first_aid.trim().to_string(),
        hospital: clean_name(&input.hospital),
        method: clean_name(&input.method),
        result: input.result.trim().to_string(),
        student_name: clean_name(&input.student_name),
        ..input.clone()
    };
    if let Some(id) = t.student_id {
        let s = students::get(conn, id)?;
        t.student_name = s.name;
        t.grade = s.grade;
        t.class_no = s.class_no;
    }
    let len = |s: &str| s.chars().count();
    let checks: [(&'static str, bool); 9] = [
        ("occurred_at", t.occurred_at > 0),
        ("student_name", (1..=30).contains(&len(&t.student_name))),
        ("grade", t.grade.is_none_or(|g| (1..=6).contains(&g))),
        ("class_no", t.class_no.is_none_or(|c| (1..=30).contains(&c))),
        ("symptom", len(&t.symptom) <= 500),
        ("first_aid", len(&t.first_aid) <= 500),
        ("hospital", len(&t.hospital) <= 50),
        ("method", len(&t.method) <= 20),
        ("result", len(&t.result) <= 1000),
    ];
    if let Some((field, _)) = checks.iter().find(|(_, ok)| !ok) {
        return Err(AppError::Validation { field });
    }
    Ok(t)
}

const COLS: &str = "id, occurred_at, student_id, student_name, grade, class_no, symptom, first_aid, hospital, method, result, created_at, updated_at";

fn row(r: &rusqlite::Row<'_>) -> rusqlite::Result<Transport> {
    Ok(Transport {
        id: r.get(0)?,
        occurred_at: r.get(1)?,
        student_id: r.get(2)?,
        student_name: r.get(3)?,
        grade: r.get(4)?,
        class_no: r.get(5)?,
        symptom: r.get(6)?,
        first_aid: r.get(7)?,
        hospital: r.get(8)?,
        method: r.get(9)?,
        result: r.get(10)?,
        created_at: r.get(11)?,
        updated_at: r.get(12)?,
    })
}

/// 최근 것부터 전부 (한 학교 1년 수십 건이라 화면이 쪽을 나눈다)
pub fn list(conn: &Connection) -> AppResult<Vec<Transport>> {
    let mut stmt = conn.prepare(&format!(
        "SELECT {COLS} FROM transport ORDER BY occurred_at DESC, id DESC"
    ))?;
    let rows = stmt.query_map([], row)?;
    Ok(rows.collect::<Result<_, _>>()?)
}

pub fn get(conn: &Connection, id: i64) -> AppResult<Transport> {
    conn.query_row(
        &format!("SELECT {COLS} FROM transport WHERE id = ?1"),
        [id],
        row,
    )
    .optional()?
    .ok_or(AppError::NotFound)
}

pub fn create(conn: &Connection, input: &TransportInput) -> AppResult<Transport> {
    let t = clean(conn, input)?;
    let now = now_ms();
    conn.execute(
        "INSERT INTO transport (occurred_at, student_id, student_name, grade, class_no, symptom, first_aid,
           hospital, method, result, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?11)",
        rusqlite::params![
            t.occurred_at,
            t.student_id,
            t.student_name,
            t.grade,
            t.class_no,
            t.symptom,
            t.first_aid,
            t.hospital,
            t.method,
            t.result,
            now
        ],
    )?;
    get(conn, conn.last_insert_rowid())
}

pub fn update(conn: &Connection, id: i64, input: &TransportInput) -> AppResult<Transport> {
    get(conn, id)?;
    let t = clean(conn, input)?;
    conn.execute(
        "UPDATE transport SET occurred_at = ?1, student_id = ?2, student_name = ?3, grade = ?4, class_no = ?5,
           symptom = ?6, first_aid = ?7, hospital = ?8, method = ?9, result = ?10, updated_at = ?11
         WHERE id = ?12",
        rusqlite::params![
            t.occurred_at,
            t.student_id,
            t.student_name,
            t.grade,
            t.class_no,
            t.symptom,
            t.first_aid,
            t.hospital,
            t.method,
            t.result,
            now_ms(),
            id
        ],
    )?;
    get(conn, id)
}

/// 지우기 (확인 창 뒤, 되돌리기 없음)
pub fn delete(conn: &Connection, id: i64) -> AppResult<()> {
    if conn.execute("DELETE FROM transport WHERE id = ?1", [id])? == 0 {
        return Err(AppError::NotFound);
    }
    Ok(())
}

/// [from, to) 안의 후송 건수 (통계)
pub fn count(conn: &Connection, from: i64, to: i64) -> AppResult<i64> {
    Ok(conn.query_row(
        "SELECT count(*) FROM transport WHERE occurred_at >= ?1 AND occurred_at < ?2",
        (from, to),
        |r| r.get(0),
    )?)
}

const HEADERS: [(&str, f64); 8] = [
    ("일시", 17.0),
    ("학년-반", 8.0),
    ("이름", 10.0),
    ("증상", 30.0),
    ("응급 처치", 30.0),
    ("병원", 16.0),
    ("이송 방법", 12.0),
    ("결과", 40.0),
];

/// "2-3", 반이 없으면 "2학년", 다 없으면 ""
pub fn seat(t: &Transport) -> String {
    match (t.grade, t.class_no) {
        (Some(g), Some(c)) => format!("{g}-{c}"),
        (Some(g), None) => format!("{g}학년"),
        (None, Some(c)) => format!("{c}반"),
        _ => String::new(),
    }
}

/// 엑셀로 저장하고 건수를 돌려준다. utc_offset_min은 PC 시간대 (한국 540)
pub fn export(conn: &Connection, path: &Path, utc_offset_min: i64) -> AppResult<usize> {
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(str::to_ascii_lowercase);
    if ext.as_deref() != Some("xlsx") || !path.is_absolute() {
        return Err(AppError::Validation { field: "path" });
    }
    if !(-720..=840).contains(&utc_offset_min) {
        return Err(AppError::Validation {
            field: "utc_offset",
        });
    }
    let list = list(conn)?;
    let build = || -> Result<Workbook, rust_xlsxwriter::XlsxError> {
        let mut wb = Workbook::new();
        let head = Format::new()
            .set_bold()
            .set_background_color("EEECF8")
            .set_border_bottom(FormatBorder::Thin)
            .set_align(FormatAlign::VerticalCenter);
        let wrap = Format::new().set_text_wrap().set_align(FormatAlign::Top);
        let when = Format::new()
            .set_num_format("yyyy-mm-dd hh:mm")
            .set_align(FormatAlign::Top)
            .set_align(FormatAlign::Left);
        let ws = wb.add_worksheet();
        ws.set_name("응급 후송 기록")?;
        for (c, (h, w)) in HEADERS.iter().enumerate() {
            ws.write_string_with_format(0, c as u16, *h, &head)?;
            ws.set_column_width(c as u16, *w)?;
        }
        ws.set_freeze_panes(1, 0)?;
        ws.set_landscape();
        ws.set_paper_size(9);
        for (i, t) in list.iter().enumerate() {
            let r = i as u32 + 1;
            let local_s = t.occurred_at.div_euclid(1000) + utc_offset_min * 60;
            ws.write_datetime_with_format(r, 0, &ExcelDateTime::from_timestamp(local_s)?, &when)?;
            let cells = [
                seat(t),
                t.student_name.clone(),
                t.symptom.clone(),
                t.first_aid.clone(),
                t.hospital.clone(),
                t.method.clone(),
                t.result.clone(),
            ];
            for (c, v) in cells.iter().enumerate() {
                ws.write_string_with_format(r, c as u16 + 1, v, &wrap)?;
            }
        }
        Ok(wb)
    };
    let mut wb = build().map_err(|_| AppError::FileUnwritable)?;
    wb.save(path).map_err(|_| AppError::FileUnwritable)?;
    Ok(list.len())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::students::tests::{db, input};

    fn inp(name: &str, at: i64) -> TransportInput {
        TransportInput {
            occurred_at: at,
            student_id: None,
            student_name: name.into(),
            grade: None,
            class_no: None,
            symptom: "가상 증상".into(),
            first_aid: "가상 처치".into(),
            hospital: "가상병원".into(),
            method: "119 구급차".into(),
            result: String::new(),
        }
    }

    #[test]
    fn add_with_roster_student_or_name_only_then_write_result() {
        let c = db();
        let s = students::create(&c, &input(2, 3, 15, "가상하늘")).unwrap();
        let mut a = inp("", 1_000);
        a.student_id = Some(s.id);
        let a = create(&c, &a).unwrap();
        assert_eq!(
            (a.student_name.as_str(), a.grade, a.class_no),
            ("가상하늘", Some(2), Some(3))
        );
        assert_eq!(seat(&a), "2-3");
        let b = create(&c, &inp("  명부 없는   학생 ", 2_000)).unwrap();
        assert_eq!(b.student_name, "명부 없는 학생");
        assert_eq!(seat(&b), "");
        assert_eq!(
            list(&c).unwrap().iter().map(|t| t.id).collect::<Vec<_>>(),
            vec![b.id, a.id],
            "최근 것부터"
        );
        // 다녀온 뒤 결과 적기
        let mut e = inp("명부 없는 학생", 2_000);
        e.result = "가상 결과: 귀가".into();
        assert_eq!(update(&c, b.id, &e).unwrap().result, "가상 결과: 귀가");
        assert_eq!(count(&c, 0, 1_500).unwrap(), 1);
        assert_eq!(
            create(&c, &inp(" ", 1)).unwrap_err(),
            AppError::Validation {
                field: "student_name"
            }
        );
        let mut bad = inp("가상", 1);
        bad.student_id = Some(9999);
        assert_eq!(create(&c, &bad).unwrap_err(), AppError::NotFound);
        delete(&c, a.id).unwrap();
        assert_eq!(delete(&c, a.id).unwrap_err(), AppError::NotFound);
    }

    #[test]
    fn export_writes_rows() {
        let c = db();
        create(&c, &inp("가상", 1_766_000_000_000)).unwrap();
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path().join("후송.xlsx");
        assert_eq!(export(&c, &p, 540).unwrap(), 1);
        let rows = crate::roster_import::read_file(&p).unwrap().rows;
        assert_eq!(rows[0][0], "일시");
        assert_eq!(rows[1][2], "가상");
        assert!(export(&c, &p, 9999).is_err());
    }
}
