//! 학생 명부 엑셀 가져오기 (PRD FR-B03, FR-B06 · Tech Spec T13, T14).
//!
//! 파일은 Rust에서만 연다. 화면에는 열 이름과 예시 값 3개, 등록 인원만 보낸다.

use std::collections::BTreeMap;
use std::path::Path;

use calamine::{Data, Reader, open_workbook_auto};
use rusqlite::{Connection, TransactionBehavior};
use serde::{Deserialize, Serialize};

use crate::app_error::{AppError, AppResult};
use crate::students::{Sex, StudentInput, clean_name, now_ms, upsert, validate};

/// 한 파일에서 읽을 최대 행 수. 학교 한 곳 명부로 넉넉하다.
const MAX_ROWS: usize = 5000;
/// 제목 줄을 찾을 때 볼 앞쪽 행 수 (NEIS 파일은 위에 제목 줄이 있다)
const HEADER_SCAN: usize = 10;

/// 읽은 시트: 모든 칸을 글자로 바꿔 둔다.
#[derive(Debug, Clone)]
pub struct Sheet {
    pub rows: Vec<Vec<String>>,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Mapping {
    pub grade: Option<usize>,
    pub class_no: Option<usize>,
    pub number: Option<usize>,
    pub name: Option<usize>,
    pub sex: Option<usize>,
}

impl Mapping {
    /// 이름 열만 있으면 된다. 학년·반·번호·성별 열은 없어도 된다 (12-19 김지안).
    fn ready(&self) -> bool {
        self.name.is_some()
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Column {
    pub index: usize,
    pub letter: String,
    pub header: String,
    pub samples: Vec<String>,
}

/// 화면 ② 열 맞추기에 보내는 값
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Opened {
    pub file_name: String,
    pub row_count: usize,
    pub columns: Vec<Column>,
    pub suggested: Mapping,
}

/// 앱 상태에 들고 있는 가져오기 세션
#[derive(Debug, Clone)]
pub struct Session {
    pub sheet: Sheet,
    pub data_start: usize,
}

// ---------- 파일 읽기 ----------

pub fn read_file(path: &Path) -> AppResult<Sheet> {
    if is_encrypted(path) {
        return Err(AppError::FileEncrypted);
    }
    let mut wb = open_workbook_auto(path).map_err(|_| AppError::FileUnreadable)?;
    let range = wb
        .worksheet_range_at(0)
        .ok_or(AppError::FileUnreadable)?
        .map_err(|_| AppError::FileUnreadable)?;
    let rows = range
        .rows()
        .take(MAX_ROWS + HEADER_SCAN)
        .map(|r| r.iter().map(cell_text).collect())
        .collect();
    Ok(Sheet { rows })
}

/// 열기 암호가 걸린 엑셀인지: OLE 복합 파일 안에 EncryptionInfo 스트림 이름이 있다.
/// 암호 걸린 xlsx·xls는 앱이 풀지 않는다 (12-19 김지안: 풀어 쓸 필요 없음).
fn is_encrypted(path: &Path) -> bool {
    const OLE: [u8; 8] = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
    let Ok(bytes) = std::fs::read(path) else {
        return false;
    };
    if !bytes.starts_with(&OLE) {
        return false;
    }
    let needle: Vec<u8> = "EncryptionInfo".encode_utf16().flat_map(u16::to_le_bytes).collect();
    bytes.windows(needle.len()).any(|w| w == needle.as_slice())
}

fn cell_text(c: &Data) -> String {
    match c {
        Data::Empty => String::new(),
        Data::String(s) => s.trim().to_string(),
        Data::Int(i) => i.to_string(),
        Data::Float(f) if f.fract() == 0.0 && f.abs() < 1e15 => format!("{}", *f as i64),
        other => other.to_string().trim().to_string(),
    }
}

// ---------- 열 자동 인식 ----------

fn norm(s: &str) -> String {
    s.chars().filter(|c| !c.is_whitespace()).collect()
}

const GRADE: &[&str] = &["학년"];
const CLASS: &[&str] = &["반", "학급"];
const NUMBER: &[&str] = &["번호", "출석번호", "번", "학생번호"];
const NAME: &[&str] = &["이름", "성명", "학생명", "학생이름", "학생성명"];
const SEX: &[&str] = &["성별", "남녀", "성"];

fn header_field(h: &str) -> Option<usize> {
    let h = norm(h);
    [GRADE, CLASS, NUMBER, NAME, SEX]
        .iter()
        .position(|words| words.contains(&h.as_str()))
}

/// 앞쪽 행 가운데 제목 단어가 가장 많이 맞는 행을 제목 줄로 본다. 2개 미만이면 제목 줄 없음.
/// 다만 이름 열 하나뿐인 명부("이름"만 있는 줄)는 그 줄을 제목 줄로 본다.
fn find_header_row(sheet: &Sheet) -> Option<usize> {
    let (idx, score) = sheet
        .rows
        .iter()
        .take(HEADER_SCAN)
        .enumerate()
        .map(|(i, r)| (i, r.iter().filter(|h| header_field(h).is_some()).count()))
        .max_by_key(|&(i, s)| (s, std::cmp::Reverse(i)))?;
    if score >= 2 {
        return Some(idx);
    }
    sheet.rows.iter().take(HEADER_SCAN).position(|r| {
        let filled: Vec<&String> = r.iter().filter(|v| !v.is_empty()).collect();
        filled.len() == 1 && header_field(filled[0]) == Some(3)
    })
}

pub fn parse_int(s: &str) -> Option<i64> {
    let t = s.trim();
    let t = t.trim_end_matches(|c: char| !c.is_ascii_digit() && c != '.');
    let t = t.strip_suffix(".0").unwrap_or(t);
    if t.is_empty() || !t.chars().all(|c| c.is_ascii_digit()) {
        return None;
    }
    t.parse().ok()
}

pub fn parse_sex(s: &str) -> Option<Sex> {
    match norm(s).to_lowercase().as_str() {
        "남" | "남자" | "m" | "male" | "1" => Some(Sex::M),
        "여" | "여자" | "f" | "female" | "2" => Some(Sex::F),
        _ => None,
    }
}

fn is_name_like(s: &str) -> bool {
    let n = s.chars().count();
    (2..=6).contains(&n)
        && s.chars()
            .all(|c| ('\u{AC00}'..='\u{D7A3}').contains(&c) || c == ' ')
}

fn column_values<'a>(sheet: &'a Sheet, start: usize, col: usize) -> impl Iterator<Item = &'a str> {
    sheet
        .rows
        .iter()
        .skip(start)
        .filter_map(move |r| r.get(col).map(String::as_str))
        .filter(|v| !v.is_empty())
}

/// 비어 있지 않은 값 중 80% 이상이 조건에 맞는지
fn mostly(sheet: &Sheet, start: usize, col: usize, f: impl Fn(&str) -> bool) -> bool {
    let (mut all, mut ok) = (0, 0);
    for v in column_values(sheet, start, col) {
        all += 1;
        if f(v) {
            ok += 1;
        }
    }
    all > 0 && ok * 5 >= all * 4
}

fn width(sheet: &Sheet) -> usize {
    sheet.rows.iter().map(Vec::len).max().unwrap_or(0)
}

pub fn suggest(sheet: &Sheet) -> (Mapping, usize) {
    let header = find_header_row(sheet);
    let start = header.map_or(0, |h| h + 1);
    let mut m = Mapping::default();

    if let Some(h) = header {
        for (col, text) in sheet.rows[h].iter().enumerate() {
            let slot = match header_field(text) {
                Some(0) => &mut m.grade,
                Some(1) => &mut m.class_no,
                Some(2) => &mut m.number,
                Some(3) => &mut m.name,
                Some(4) => &mut m.sex,
                _ => continue,
            };
            if slot.is_none() {
                *slot = Some(col);
            }
        }
    }

    // 제목으로 못 찾은 항목은 값 모양으로 추정한다 (T14)
    let used =
        |m: &Mapping, c: usize| [m.grade, m.class_no, m.number, m.name, m.sex].contains(&Some(c));
    let cols = width(sheet);
    if m.sex.is_none() {
        m.sex = (0..cols).find(|&c| {
            !used(&m, c)
                && mostly(sheet, start, c, |v| {
                    parse_sex(v).is_some() && !v.chars().all(|d| d.is_ascii_digit())
                })
        });
    }
    if m.name.is_none() {
        m.name = (0..cols).find(|&c| !used(&m, c) && mostly(sheet, start, c, is_name_like));
    }
    let numeric: Vec<usize> = (0..cols)
        .filter(|&c| {
            !used(&m, c)
                && mostly(sheet, start, c, |v| {
                    parse_int(v).is_some_and(|n| (1..=99).contains(&n))
                })
        })
        .collect();
    let mut rest = numeric.into_iter();
    for slot in [&mut m.grade, &mut m.class_no, &mut m.number] {
        if slot.is_none() {
            *slot = rest.next();
        }
    }
    (m, start)
}

fn letter(mut i: usize) -> String {
    let mut s = Vec::new();
    loop {
        s.push((b'A' + (i % 26) as u8) as char);
        if i < 26 {
            break;
        }
        i = i / 26 - 1;
    }
    s.iter().rev().collect()
}

pub fn open(sheet: Sheet, file_name: String) -> (Opened, Session) {
    let (suggested, start) = suggest(&sheet);
    let header_row = start.checked_sub(1);
    let columns = (0..width(&sheet))
        .map(|c| Column {
            index: c,
            letter: letter(c),
            header: header_row
                .and_then(|h| sheet.rows[h].get(c).cloned())
                .unwrap_or_default(),
            samples: column_values(&sheet, start, c)
                .take(3)
                .map(String::from)
                .collect(),
        })
        .collect();
    let row_count = sheet
        .rows
        .iter()
        .skip(start)
        .filter(|r| r.iter().any(|v| !v.is_empty()))
        .count();
    (
        Opened {
            file_name,
            row_count,
            columns,
            suggested,
        },
        Session {
            sheet,
            data_start: start,
        },
    )
}

// ---------- 등록 ----------

/// 등록할 학생 목록. 이름이 없거나 맞지 않는 행은 조용히 건너뛴다
/// (2026-12-18 결정: 따로 표시하지 않음). 학년·반·번호·성별은 읽히면 넣고, 비거나 읽을 수 없으면
/// 빈 칸으로 둔다 (12-19 김지안: 이름만으로 등록).
/// 같은 학생이 두 번 나오면(번호가 다 있으면 같은 자리, 아니면 이름과 빈 칸까지 같음) 뒤의 것을 쓴다.
pub fn students(
    session: &Session,
    mapping: &Mapping,
    school_year: i64,
) -> AppResult<Vec<StudentInput>> {
    if !mapping.ready() {
        return Err(AppError::Validation { field: "mapping" });
    }
    let mut seen: BTreeMap<String, usize> = BTreeMap::new();
    let mut out: Vec<StudentInput> = Vec::new();
    for row in session.sheet.rows.iter().skip(session.data_start) {
        let get = |col: Option<usize>| col.and_then(|i| row.get(i)).map(String::as_str).unwrap_or("");
        let int_in = |col: Option<usize>, max: i64| parse_int(get(col)).filter(|v| (1..=max).contains(v));
        let input = StudentInput {
            school_year,
            grade: int_in(mapping.grade, 6),
            class_no: int_in(mapping.class_no, 30),
            number: int_in(mapping.number, 99),
            name: clean_name(get(mapping.name)),
            sex: parse_sex(get(mapping.sex)),
        };
        let Ok(valid) = validate(&input) else {
            continue;
        };
        let key = match (valid.grade, valid.class_no, valid.number) {
            (Some(g), Some(c), Some(n)) => format!("{g}-{c}-{n}"),
            (g, c, n) => format!("{g:?}-{c:?}-{n:?}-{}", valid.name),
        };
        match seen.get(&key) {
            Some(&i) => out[i] = valid,
            None => {
                seen.insert(key, out.len());
                out.push(valid);
            }
        }
    }
    Ok(out)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct CommitResult {
    pub created: usize,
    pub updated: usize,
}

/// 한 트랜잭션으로 등록한다. 중간에 실패하면 아무것도 바뀌지 않는다.
pub fn commit(conn: &mut Connection, list: &[StudentInput]) -> AppResult<CommitResult> {
    let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let now = now_ms();
    let mut r = CommitResult {
        created: 0,
        updated: 0,
    };
    for s in list {
        if upsert(&tx, s, now)? {
            r.created += 1;
        } else {
            r.updated += 1;
        }
    }
    tx.commit()?;
    Ok(r)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::students::tests::{db, input};
    use crate::students::{create, list};

    fn sheet(rows: &[&[&str]]) -> Sheet {
        Sheet {
            rows: rows
                .iter()
                .map(|r| r.iter().map(|s| s.to_string()).collect())
                .collect(),
        }
    }

    fn neis_like() -> Sheet {
        sheet(&[
            &["2026학년도 2학년 명렬표", "", "", "", "", ""],
            &["", "", "", "", "", ""],
            &["학년", "반", "번호", "성명", "성별", "생년월일"],
            &["2", "3", "15", "가상하늘", "여", "2011-05-01"],
            &["2", "3", "16", "가상현", "남", "2011-06-02"],
            &["2.0", "3", "17", "가상예린", "여자", "2011-07-03"],
            &["", "", "", "", "", ""],
            &["2", "3", "", "번호없음", "여", ""],
        ])
    }

    #[test]
    fn finds_title_row_below_a_banner_and_maps_columns() {
        let (opened, session) = open(neis_like(), "명렬표.xlsx".into());
        assert_eq!(
            opened.suggested,
            Mapping {
                grade: Some(0),
                class_no: Some(1),
                number: Some(2),
                name: Some(3),
                sex: Some(4)
            }
        );
        assert_eq!(session.data_start, 3);
        assert_eq!(opened.columns[3].header, "성명");
        assert_eq!(
            opened.columns[3].samples,
            vec!["가상하늘", "가상현", "가상예린"]
        );
        assert_eq!(opened.columns[5].letter, "F");
        assert_eq!(opened.row_count, 4);
    }

    #[test]
    fn other_header_words_are_recognized() {
        let s = sheet(&[
            &["학 년", "학급", "출석번호", "학생명", "남녀"],
            &["1", "2", "3", "가상", "M"],
        ]);
        let (m, _) = suggest(&s);
        assert_eq!(
            m,
            Mapping {
                grade: Some(0),
                class_no: Some(1),
                number: Some(2),
                name: Some(3),
                sex: Some(4)
            }
        );
    }

    #[test]
    fn guesses_columns_from_values_without_titles() {
        let s = sheet(&[
            &["여", "가상하늘", "1", "2", "11"],
            &["남", "가상현", "1", "2", "12"],
            &["여", "가상예린", "1", "2", "13"],
        ]);
        let (m, start) = suggest(&s);
        assert_eq!(start, 0);
        assert_eq!(
            m,
            Mapping {
                grade: Some(2),
                class_no: Some(3),
                number: Some(4),
                name: Some(1),
                sex: Some(0)
            }
        );
    }

    #[test]
    fn school_year_title_is_not_taken_for_grade() {
        let s = sheet(&[
            &["학년도", "학년", "반", "번호", "이름", "성별"],
            &["2026", "1", "1", "1", "가상", "여"],
        ]);
        let (m, _) = suggest(&s);
        assert_eq!(m.grade, Some(1));
    }

    #[test]
    fn counts_only_rows_that_can_be_registered() {
        let (opened, session) = open(neis_like(), "x".into());
        let list = students(&session, &opened.suggested, 2026).unwrap();
        // 번호가 빈 "번호없음" 학생도 이름이 있으니 등록한다
        assert_eq!(list.len(), 4);
        assert_eq!(list[2].grade, Some(2));
        assert_eq!(list[2].sex, Some(Sex::F));
        assert_eq!((list[3].grade, list[3].class_no, list[3].number), (Some(2), Some(3), None));
    }

    #[test]
    fn a_names_only_sheet_is_enough() {
        let s = sheet(&[&["이름"], &["가상하늘"], &["가상현"], &[""], &["가상하늘"]]);
        let (opened, session) = open(s, "x".into());
        assert_eq!(opened.suggested.name, Some(0));
        assert_eq!(opened.suggested.grade, None);
        let rows = students(&session, &opened.suggested, 2026).unwrap();
        assert_eq!(rows.len(), 2, "빈 줄은 건너뛰고 같은 이름은 한 번");
        assert_eq!(rows[0].seat(), None);
        assert_eq!(rows[0].sex, None);

        // 두 번 가져와도 늘지 않고, 나중에 번호 있는 명부를 가져오면 그 학생에게 번호가 채워진다
        let mut c = db();
        assert_eq!(commit(&mut c, &rows).unwrap(), CommitResult { created: 2, updated: 0 });
        assert_eq!(commit(&mut c, &rows).unwrap(), CommitResult { created: 0, updated: 2 });
        let full = sheet(&[&["학년", "반", "번호", "이름", "성별"], &["2", "3", "15", "가상하늘", "여"]]);
        let (o2, s2) = open(full, "y".into());
        let l2 = students(&s2, &o2.suggested, 2026).unwrap();
        assert_eq!(commit(&mut c, &l2).unwrap(), CommitResult { created: 0, updated: 1 });
        let all = list(&c, 2026, true).unwrap();
        assert_eq!(all.len(), 2);
        assert_eq!((all[0].name.as_str(), all[0].number, all[0].sex), ("가상하늘", Some(15), Some(Sex::F)));
    }

    #[test]
    fn mapping_without_name_is_rejected() {
        let (_, session) = open(neis_like(), "x".into());
        let m = Mapping {
            name: None,
            ..Mapping {
                grade: Some(0),
                class_no: Some(1),
                number: Some(2),
                name: Some(3),
                sex: Some(4),
            }
        };
        assert_eq!(
            students(&session, &m, 2026).unwrap_err(),
            AppError::Validation { field: "mapping" }
        );
    }

    #[test]
    fn import_matches_students_added_by_hand() {
        // 명부 없이 시작해 바로 추가한 학생은 가져오기에서 새로 만들지 않고 맞춘다 (AC-08)
        let mut c = db();
        let by_hand = input(2, 3, 15, "가상하늘");
        let before = create(&c, &by_hand).unwrap();

        let (opened, session) = open(neis_like(), "x".into());
        let list_in = students(&session, &opened.suggested, 2026).unwrap();
        let r = commit(&mut c, &list_in).unwrap();
        assert_eq!(
            r,
            CommitResult {
                created: 3,
                updated: 1
            }
        );

        let all = list(&c, 2026, true).unwrap();
        assert_eq!(all.len(), 4);
        assert_eq!(all[0].id, before.id);

        // 두 번 가져와도 늘지 않는다 (AC-07)
        let r2 = commit(&mut c, &list_in).unwrap();
        assert_eq!(
            r2,
            CommitResult {
                created: 0,
                updated: 4
            }
        );
        assert_eq!(list(&c, 2026, true).unwrap().len(), 4);
    }

    #[test]
    fn parses_numbers_and_sex_loosely() {
        assert_eq!(parse_int("03"), Some(3));
        assert_eq!(parse_int("3반"), Some(3));
        assert_eq!(parse_int("15.0"), Some(15));
        assert_eq!(parse_int("abc"), None);
        assert_eq!(parse_sex(" 남자 "), Some(Sex::M));
        assert_eq!(parse_sex("F"), Some(Sex::F));
        assert_eq!(parse_sex("?"), None);
        assert_eq!(letter(27), "AB");
    }

    #[test]
    fn reads_a_real_xlsx_file() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("명렬표.xlsx");
        let mut wb = rust_xlsxwriter::Workbook::new();
        let ws = wb.add_worksheet();
        for (c, h) in ["학년", "반", "번호", "성명", "성별"].iter().enumerate() {
            ws.write_string(0, c as u16, *h).unwrap();
        }
        ws.write_number(1, 0, 1.0).unwrap();
        ws.write_number(1, 1, 2.0).unwrap();
        ws.write_number(1, 2, 3.0).unwrap();
        ws.write_string(1, 3, "가상학생").unwrap();
        ws.write_string(1, 4, "여").unwrap();
        wb.save(&path).unwrap();

        let sheet = read_file(&path).unwrap();
        assert_eq!(sheet.rows[1], vec!["1", "2", "3", "가상학생", "여"]);
    }

    #[test]
    fn password_protected_file_is_reported() {
        // LibreOffice로 만든 가상 명부, 열기 암호 걸림
        let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/encrypted_roster.xlsx");
        assert_eq!(read_file(&path).unwrap_err(), AppError::FileEncrypted);
    }

    #[test]
    fn unreadable_file_is_reported() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("x.xlsx");
        std::fs::write(&path, b"not a spreadsheet").unwrap();
        assert_eq!(read_file(&path).unwrap_err(), AppError::FileUnreadable);
    }
}
