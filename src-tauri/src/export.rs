//! 일지 내보내기: 엑셀 파일과 인쇄용 목록 (PRD FR-E01~E04, AC-18·19 · Tech Spec G export_xlsx, print_rows).
//!
//! 일지 목록과 같은 조건 함수(filter_sql)를 써서, 화면에 보이는 기록과 파일의 줄이 같게 한다.
//! 파일 경로·학생 이름·내용은 오류나 로그에 남기지 않는다 (T15).

use std::path::Path;

use rusqlite::{Connection, ToSql};
use rust_xlsxwriter::{ExcelDateTime, Format, FormatAlign, FormatBorder, Workbook};
use serde::Serialize;

use crate::app_error::{AppError, AppResult};
use crate::logbook::{Filter, filter_sql};
use crate::records::{RecordRow, select_rows};
use crate::students::Sex;

/// 한 번에 내보내는 최대 기록 수 (한 학교 몇 년치보다 넉넉하게)
pub const EXPORT_MAX: i64 = 100_000;
/// 인쇄 미리보기에 그리는 최대 기록 수. 넘으면 truncated
pub const PRINT_MAX: i64 = 3_000;

/// 조건에 맞는 기록 전부, 화면과 같은 순서(최근 것부터)
pub fn rows(conn: &Connection, f: &Filter, limit: i64) -> AppResult<Vec<RecordRow>> {
    let (where_sql, params) = filter_sql(f)?;
    let refs: Vec<&dyn ToSql> = params.iter().map(|b| b.as_ref()).collect();
    select_rows(
        conn,
        &where_sql,
        &refs,
        "r.occurred_at DESC, r.id DESC",
        limit,
    )
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct PrintRows {
    pub items: Vec<RecordRow>,
    pub truncated: bool,
}

pub fn print_rows(conn: &Connection, f: &Filter) -> AppResult<PrintRows> {
    let mut items = rows(conn, f, PRINT_MAX + 1)?;
    let truncated = items.len() as i64 > PRINT_MAX;
    items.truncate(PRINT_MAX as usize);
    Ok(PrintRows { items, truncated })
}

/// 학년·반·번호·성별은 비어 있으면 빈칸 (PRD v0.4)
const HEADERS: [(&str, f64); 11] = [
    ("일시", 17.0),
    ("학년", 6.0),
    ("반", 5.0),
    ("번호", 6.0),
    ("이름", 10.0),
    ("성별", 6.0),
    ("분류", 18.0),
    ("주호소", 20.0),
    ("상담 내용", 60.0),
    ("조치", 22.0),
    ("기타 조치", 20.0),
];

/// 엑셀로 저장하고 줄 수를 돌려준다. utc_offset_min은 PC 시간대 (한국 540).
pub fn write_xlsx(
    conn: &Connection,
    f: &Filter,
    path: &Path,
    utc_offset_min: i64,
) -> AppResult<usize> {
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
    let list = rows(conn, f, EXPORT_MAX + 1)?;
    if list.len() as i64 > EXPORT_MAX {
        return Err(AppError::Validation { field: "too_many" });
    }
    let mut wb = build(&list, utc_offset_min).map_err(|_| AppError::FileUnwritable)?;
    wb.save(path).map_err(|_| AppError::FileUnwritable)?;
    Ok(list.len())
}

fn build(list: &[RecordRow], utc_offset_min: i64) -> Result<Workbook, rust_xlsxwriter::XlsxError> {
    let mut wb = Workbook::new();
    let head = Format::new()
        .set_bold()
        .set_background_color("EEECF8")
        .set_border_bottom(FormatBorder::Thin)
        .set_align(FormatAlign::VerticalCenter);
    let top = Format::new().set_align(FormatAlign::Top);
    let wrap = Format::new().set_text_wrap().set_align(FormatAlign::Top);
    let when = Format::new()
        .set_num_format("yyyy-mm-dd hh:mm")
        .set_align(FormatAlign::Top)
        .set_align(FormatAlign::Left);

    let ws = wb.add_worksheet();
    ws.set_name("상담 일지")?;
    for (c, (h, w)) in HEADERS.iter().enumerate() {
        ws.write_string_with_format(0, c as u16, *h, &head)?;
        ws.set_column_width(c as u16, *w)?;
    }
    ws.set_freeze_panes(1, 0)?;
    ws.set_landscape();
    ws.set_paper_size(9); // A4
    ws.set_repeat_rows(0, 0)?;

    for (i, r) in list.iter().enumerate() {
        let row = (i + 1) as u32;
        let local_s = r.occurred_at.div_euclid(1000) + utc_offset_min * 60;
        let dt = ExcelDateTime::from_timestamp(local_s)?;
        ws.write_datetime_with_format(row, 0, &dt, &when)?;
        // write_string은 "="로 시작해도 수식이 아니라 글자로 저장된다
        let s = &r.student;
        for (col, v) in [(1u16, s.grade), (2, s.class_no), (3, s.number)] {
            match v {
                Some(n) => ws.write_number_with_format(row, col, n as f64, &top)?,
                None => ws.write_blank(row, col, &top)?,
            };
        }
        ws.write_string_with_format(row, 4, &s.name, &top)?;
        let sex = match s.sex {
            Some(Sex::F) => "여",
            Some(Sex::M) => "남",
            None => "",
        };
        ws.write_string_with_format(row, 5, sex, &top)?;
        ws.write_string_with_format(row, 6, r.categories.join(", "), &wrap)?;
        ws.write_string_with_format(row, 7, r.chief_complaint.as_deref().unwrap_or(""), &wrap)?;
        ws.write_string_with_format(row, 8, &r.body, &wrap)?;
        ws.write_string_with_format(row, 9, r.actions.join(", "), &wrap)?;
        ws.write_string_with_format(row, 10, r.action_memo.as_deref().unwrap_or(""), &wrap)?;
    }
    let last = list.len() as u32;
    ws.autofilter(0, 0, last, (HEADERS.len() - 1) as u16)?;
    Ok(wb)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::records::{self, LookupKind, NewRecord};
    use crate::students::tests::{db, input};
    use crate::students::{self, Sex};

    fn seed(c: &mut Connection) -> (i64, i64) {
        let a = students::create(c, &input(2, 3, 15, "김하늘")).unwrap();
        let mut bi = input(1, 2, 7, "=박서준");
        bi.sex = Some(Sex::M);
        let b = students::create(c, &bi).unwrap();
        let cats = records::lookup_active(c, LookupKind::Category).unwrap();
        let acts = records::lookup_active(c, LookupKind::Action).unwrap();
        let base = 1_797_000_000_000;
        for (i, sid) in [a.id, b.id, a.id].iter().enumerate() {
            records::create(
                c,
                &NewRecord {
                    student_ids: vec![*sid],
                    occurred_at: base + i as i64 * 3_600_000,
                    category_ids: vec![cats[i % 2].id],
                    chief_complaint: Some(format!("주호소 {i}")),
                    body: format!("내용 {i}\n둘째 줄"),
                    action_ids: vec![acts[0].id],
                    action_memo: None,
                },
            )
            .unwrap();
        }
        (base, base + 10 * 3_600_000)
    }

    fn filter(from: i64, to: i64) -> Filter {
        Filter {
            from,
            to,
            ..Default::default()
        }
    }

    #[test]
    fn export_matches_screen_rows() {
        let mut c = db();
        let (from, to) = seed(&mut c);
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("상담일지.xlsx");
        // 화면(record_search)과 같은 조건
        let mut f = filter(from, to);
        f.grades = vec![2];
        let screen = crate::logbook::search(&c, &f).unwrap();
        let n = write_xlsx(&c, &f, &path, 540).unwrap();
        assert_eq!(n as i64, screen.total);
        assert_eq!(n, 2);

        use calamine::{Reader, Xlsx, open_workbook};
        let mut wb: Xlsx<_> = open_workbook(&path).unwrap();
        let range = wb.worksheet_range("상담 일지").unwrap();
        let rows: Vec<_> = range.rows().collect();
        assert_eq!(rows.len(), 3);
        assert_eq!(rows[0][0].to_string(), "일시");
        // 최근 것부터, 화면과 같은 순서
        assert_eq!(rows[0].len(), 11);
        assert_eq!(rows[1][7].to_string(), "주호소 2");
        assert_eq!(rows[2][7].to_string(), "주호소 0");
        assert_eq!(rows[1][4].to_string(), "김하늘");
        assert_eq!(rows[1][1].to_string(), "2");
        assert_eq!(rows[1][8].to_string(), "내용 2\n둘째 줄");
    }

    #[test]
    fn names_starting_with_equals_stay_text() {
        let mut c = db();
        let (from, to) = seed(&mut c);
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("a.xlsx");
        let mut f = filter(from, to);
        f.grades = vec![1];
        write_xlsx(&c, &f, &path, 540).unwrap();
        use calamine::{Data, Reader, Xlsx, open_workbook};
        let mut wb: Xlsx<_> = open_workbook(&path).unwrap();
        let range = wb.worksheet_range("상담 일지").unwrap();
        let cell = range.get((1, 4)).unwrap();
        assert_eq!(cell, &Data::String("=박서준".into()));
        assert!(wb.worksheet_formula("상담 일지").unwrap().is_empty());
    }

    #[test]
    fn deleted_records_are_not_exported() {
        let mut c = db();
        let (from, to) = seed(&mut c);
        let f = filter(from, to);
        let first = crate::logbook::search(&c, &f).unwrap().items[0].id;
        crate::logbook::delete(&c, first).unwrap();
        assert_eq!(rows(&c, &f, EXPORT_MAX).unwrap().len(), 2);
        assert_eq!(print_rows(&c, &f).unwrap().items.len(), 2);
    }

    #[test]
    fn rejects_bad_path_and_offset() {
        let mut c = db();
        let (from, to) = seed(&mut c);
        let f = filter(from, to);
        let dir = tempfile::tempdir().unwrap();
        let bad = |p: &Path, off| write_xlsx(&c, &f, p, off).unwrap_err();
        assert_eq!(
            bad(&dir.path().join("a.csv"), 540),
            AppError::Validation { field: "path" }
        );
        assert_eq!(
            bad(Path::new("rel.xlsx"), 540),
            AppError::Validation { field: "path" }
        );
        assert_eq!(
            bad(&dir.path().join("a.xlsx"), 5000),
            AppError::Validation {
                field: "utc_offset"
            }
        );
        // 없는 폴더 → 쓰기 실패 (경로는 오류에 담지 않는다)
        assert_eq!(
            bad(&dir.path().join("없음").join("a.xlsx"), 540),
            AppError::FileUnwritable
        );
    }
}
