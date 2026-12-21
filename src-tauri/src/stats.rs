//! 통계 (PRD v0.5 FR-J05, UI-14): 기간 안 상담 기록을 분류별·조치별·반별로 센다. 그래프는 없다.
//!
//! 건수 = 상담 기록 수 (여러 학생을 함께 기록하면 학생마다 한 건). 한 기록에 분류가 여럿이면 분류마다 하나씩 센다.
//! 학생 수 = 그 안의 서로 다른 학생. 휴지통의 기록은 세지 않는다 (일지 목록과 같음).

use std::path::Path;

use rusqlite::Connection;
use rust_xlsxwriter::{Format, FormatAlign, FormatBorder, Workbook, Worksheet, XlsxError};
use serde::Serialize;

use crate::app_error::{AppError, AppResult};
use crate::transports;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Count {
    pub name: String,
    pub records: i64,
    pub students: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct ClassCount {
    pub grade: Option<i64>,
    pub class_no: Option<i64>,
    pub records: i64,
    pub students: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Stats {
    pub records: i64,
    pub students: i64,
    pub transports: i64,
    pub by_category: Vec<Count>,
    pub by_action: Vec<Count>,
    pub by_class: Vec<ClassCount>,
}

const IN_RANGE: &str = "r.deleted_at IS NULL AND r.occurred_at >= ?1 AND r.occurred_at < ?2";

/// 켜진 항목은 0건이어도, 꺼진 항목은 그 기간에 쓰였을 때만 보인다. 순서는 설정의 순서
fn by_lookup(
    conn: &Connection,
    table: &str,
    link: &str,
    col: &str,
    from: i64,
    to: i64,
) -> AppResult<Vec<Count>> {
    let sql = format!(
        "SELECT l.name, count(r.id), count(DISTINCT r.student_id)
         FROM {table} l
         LEFT JOIN {link} x ON x.{col} = l.id
         LEFT JOIN counseling_record r ON r.id = x.record_id AND {IN_RANGE}
         GROUP BY l.id
         HAVING l.active = 1 OR count(r.id) > 0
         ORDER BY l.sort_order, l.id"
    );
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map((from, to), |r| {
        Ok(Count {
            name: r.get(0)?,
            records: r.get(1)?,
            students: r.get(2)?,
        })
    })?;
    Ok(rows.collect::<Result<_, _>>()?)
}

/// [from, to) UTC ms. 화면이 PC 시간대의 학년도·달 경계로 계산한다.
pub fn stats(conn: &Connection, from: i64, to: i64) -> AppResult<Stats> {
    if from >= to {
        return Err(AppError::Validation { field: "range" });
    }
    let (records, students) = conn.query_row(
        &format!("SELECT count(*), count(DISTINCT r.student_id) FROM counseling_record r WHERE {IN_RANGE}"),
        (from, to),
        |r| Ok((r.get(0)?, r.get(1)?)),
    )?;
    let mut stmt = conn.prepare(&format!(
        "SELECT s.grade, s.class_no, count(*), count(DISTINCT r.student_id)
         FROM counseling_record r JOIN student s ON s.id = r.student_id
         WHERE {IN_RANGE}
         GROUP BY s.grade, s.class_no
         ORDER BY s.grade IS NULL, s.grade, s.class_no IS NULL, s.class_no"
    ))?;
    let by_class = stmt
        .query_map((from, to), |r| {
            Ok(ClassCount {
                grade: r.get(0)?,
                class_no: r.get(1)?,
                records: r.get(2)?,
                students: r.get(3)?,
            })
        })?
        .collect::<Result<_, _>>()?;
    Ok(Stats {
        records,
        students,
        transports: transports::count(conn, from, to)?,
        by_category: by_lookup(conn, "category", "record_category", "category_id", from, to)?,
        by_action: by_lookup(conn, "action", "record_action", "action_id", from, to)?,
        by_class,
    })
}

fn class_label(c: &ClassCount) -> String {
    match (c.grade, c.class_no) {
        (Some(g), Some(n)) => format!("{g}학년 {n}반"),
        (Some(g), None) => format!("{g}학년 (반 없음)"),
        _ => "학년·반 없음".into(),
    }
}

fn table(
    ws: &mut Worksheet,
    at: u32,
    title: &str,
    rows: &[(String, i64, i64)],
    head: &Format,
    bold: &Format,
) -> Result<u32, XlsxError> {
    ws.write_string_with_format(at, 0, title, bold)?;
    for (c, h) in ["항목", "건수", "학생 수"].iter().enumerate() {
        ws.write_string_with_format(at + 1, c as u16, *h, head)?;
    }
    for (i, (name, n, s)) in rows.iter().enumerate() {
        let r = at + 2 + i as u32;
        ws.write_string(r, 0, name)?;
        ws.write_number(r, 1, *n as f64)?;
        ws.write_number(r, 2, *s as f64)?;
    }
    Ok(at + 3 + rows.len() as u32)
}

/// 통계를 엑셀 한 장에 표 넷(합계·분류별·조치별·반별)으로 저장한다. period는 맨 위에 적는 기간 글자
pub fn export(conn: &Connection, from: i64, to: i64, period: &str, path: &Path) -> AppResult<()> {
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(str::to_ascii_lowercase);
    if ext.as_deref() != Some("xlsx") || !path.is_absolute() {
        return Err(AppError::Validation { field: "path" });
    }
    let st = stats(conn, from, to)?;
    let build = || -> Result<Workbook, XlsxError> {
        let mut wb = Workbook::new();
        let head = Format::new()
            .set_bold()
            .set_background_color("EEECF8")
            .set_border_bottom(FormatBorder::Thin)
            .set_align(FormatAlign::VerticalCenter);
        let bold = Format::new().set_bold();
        let ws = wb.add_worksheet();
        ws.set_name("통계")?;
        ws.set_column_width(0, 24)?;
        ws.set_column_width(1, 10)?;
        ws.set_column_width(2, 10)?;
        ws.write_string_with_format(
            0,
            0,
            format!(
                "보건실 통계 · {}",
                period.chars().take(40).collect::<String>()
            ),
            &bold,
        )?;
        let total = vec![
            ("상담".to_string(), st.records, st.students),
            ("응급 후송".to_string(), st.transports, 0),
        ];
        let mut at = table(ws, 2, "합계", &total, &head, &bold)?;
        let pick = |v: &[Count]| {
            v.iter()
                .map(|c| (c.name.clone(), c.records, c.students))
                .collect::<Vec<_>>()
        };
        at = table(ws, at, "상담 분류별", &pick(&st.by_category), &head, &bold)?;
        at = table(ws, at, "조치별", &pick(&st.by_action), &head, &bold)?;
        let classes: Vec<_> = st
            .by_class
            .iter()
            .map(|c| (class_label(c), c.records, c.students))
            .collect();
        table(ws, at, "반별", &classes, &head, &bold)?;
        Ok(wb)
    };
    let mut wb = build().map_err(|_| AppError::FileUnwritable)?;
    wb.save(path).map_err(|_| AppError::FileUnwritable)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::students::tests::{db, input, name_only};

    fn add(c: &Connection, student: i64, at: i64, cats: &[i64], acts: &[i64]) -> i64 {
        c.execute(
            "INSERT INTO counseling_record (student_id, occurred_at, body, created_at, updated_at) VALUES (?1, ?2, '가상', 0, 0)",
            (student, at),
        )
        .unwrap();
        let id = c.last_insert_rowid();
        for k in cats {
            c.execute("INSERT INTO record_category VALUES (?1, ?2)", (id, k))
                .unwrap();
        }
        for k in acts {
            c.execute("INSERT INTO record_action VALUES (?1, ?2)", (id, k))
                .unwrap();
        }
        id
    }

    fn id_of(c: &Connection, table: &str, name: &str) -> i64 {
        c.query_row(
            &format!("SELECT id FROM {table} WHERE name = ?1"),
            [name],
            |r| r.get(0),
        )
        .unwrap()
    }

    #[test]
    fn counts_records_and_students_by_category_action_and_class() {
        let c = db();
        let a = crate::students::create(&c, &input(1, 1, 1, "가상가"))
            .unwrap()
            .id;
        let b = crate::students::create(&c, &input(1, 1, 2, "가상나"))
            .unwrap()
            .id;
        let d = crate::students::create(&c, &input(2, 3, 1, "가상다"))
            .unwrap()
            .id;
        let e = crate::students::create(&c, &name_only("가상라"))
            .unwrap()
            .id;
        let body = id_of(&c, "category", "신체 증상");
        let inf = id_of(&c, "category", "감염병");
        let hosp = id_of(&c, "action", "병원 의뢰");
        add(&c, a, 100, &[body], &[hosp]);
        add(&c, a, 110, &[body, inf], &[]);
        add(&c, b, 120, &[inf], &[]);
        add(&c, d, 130, &[body], &[hosp]);
        add(&c, e, 140, &[body], &[]);
        add(&c, d, 999, &[body], &[]); // 기간 밖
        let gone = add(&c, b, 150, &[body], &[]);
        c.execute(
            "UPDATE counseling_record SET deleted_at = 1 WHERE id = ?1",
            [gone],
        )
        .unwrap();
        // 꺼진 분류는 쓰였을 때만
        c.execute("UPDATE category SET active = 0 WHERE name = '성'", [])
            .unwrap();

        let s = stats(&c, 0, 500).unwrap();
        assert_eq!((s.records, s.students), (5, 4));
        let cat = |n: &str| {
            s.by_category
                .iter()
                .find(|x| x.name == n)
                .map(|x| (x.records, x.students))
        };
        assert_eq!(cat("신체 증상"), Some((4, 3)));
        assert_eq!(cat("감염병"), Some((2, 2)));
        assert_eq!(cat("기타"), Some((0, 0)), "켜진 분류는 0건도 보임");
        assert_eq!(cat("성"), None);
        assert_eq!(s.by_category[0].name, "신체 증상", "설정 순서");
        let act = s.by_action.iter().find(|x| x.name == "병원 의뢰").unwrap();
        assert_eq!((act.records, act.students), (2, 2));
        let cls: Vec<_> = s
            .by_class
            .iter()
            .map(|x| (x.grade, x.class_no, x.records, x.students))
            .collect();
        assert_eq!(
            cls,
            vec![
                (Some(1), Some(1), 3, 2),
                (Some(2), Some(3), 1, 1),
                (None, None, 1, 1)
            ]
        );
        assert!(stats(&c, 5, 5).is_err());

        let dir = tempfile::tempdir().unwrap();
        let p = dir.path().join("통계.xlsx");
        export(&c, 0, 500, "2026학년도", &p).unwrap();
        let rows = crate::roster_import::read_file(&p).unwrap().rows;
        assert!(
            rows.iter()
                .any(|r| r.first().map(String::as_str) == Some("신체 증상")
                    && r[1] == "4"
                    && r[2] == "3")
        );
        assert!(
            rows.iter()
                .any(|r| r.first().map(String::as_str) == Some("1학년 1반") && r[1] == "3")
        );
    }
}
