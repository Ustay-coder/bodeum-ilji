//! 학생 명부 엑셀 가져오기 (PRD FR-B03, FR-B06 · Tech Spec T13, T14).
//!
//! 파일은 Rust에서만 연다. 화면에는 열 이름과 예시 값 3개, 등록 인원만 보낸다.

use std::collections::{BTreeMap, BTreeSet};
use std::path::Path;

use calamine::{Data, Reader, open_workbook_auto};
use rusqlite::{Connection, TransactionBehavior};
use serde::{Deserialize, Serialize};

use crate::app_error::{AppError, AppResult};
use crate::students::{
    COLUMNS, Sex, Student, StudentInput, clean_name, find_existing, now_ms, row_to_student,
    seat_order, set_prev, upsert, validate,
};

/// 한 파일에서 읽을 최대 행 수. 학교 한 곳 명부로 넉넉하다.
const MAX_ROWS: usize = 5000;
/// 제목 줄을 찾을 때 볼 앞쪽 행 수 (NEIS 파일은 위에 제목 줄이 있다)
pub(crate) const HEADER_SCAN: usize = 10;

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
    read_file_max(path, MAX_ROWS)
}

/// 첫 시트를 글자로 읽는다. csv도 읽는다 (UTF-8, 아니면 한국어 Windows 기본 CP949).
pub fn read_file_max(path: &Path, max_rows: usize) -> AppResult<Sheet> {
    let is_csv = path
        .extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| e.eq_ignore_ascii_case("csv"));
    if is_csv {
        let bytes = std::fs::read(path).map_err(|_| AppError::FileUnreadable)?;
        let mut rows = parse_csv(&decode_text(&bytes));
        rows.truncate(max_rows + HEADER_SCAN);
        return Ok(Sheet { rows });
    }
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
        .take(max_rows + HEADER_SCAN)
        .map(|r| r.iter().map(cell_text).collect())
        .collect();
    Ok(Sheet { rows })
}

/// UTF-8(BOM 있어도 됨)이면 그대로, 아니면 CP949(EUC-KR)로 읽는다. 엑셀 "CSV" 저장은 보통 CP949다.
pub(crate) fn decode_text(bytes: &[u8]) -> String {
    let b = bytes.strip_prefix(&[0xEF, 0xBB, 0xBF]).unwrap_or(bytes);
    match std::str::from_utf8(b) {
        Ok(s) => s.to_string(),
        Err(_) => encoding_rs::EUC_KR.decode(b).0.into_owned(),
    }
}

/// 쉼표로 나눈 줄 (따옴표 안 쉼표·줄바꿈, "" 는 따옴표 하나). 칸 앞뒤 공백은 지운다.
pub(crate) fn parse_csv(text: &str) -> Vec<Vec<String>> {
    let mut rows = Vec::new();
    let mut row = Vec::new();
    let mut cell = String::new();
    let mut quoted = false;
    let mut chars = text.chars().peekable();
    while let Some(c) = chars.next() {
        if quoted {
            match c {
                '"' if chars.peek() == Some(&'"') => {
                    cell.push('"');
                    chars.next();
                }
                '"' => quoted = false,
                _ => cell.push(c),
            }
            continue;
        }
        match c {
            '"' if cell.trim().is_empty() => {
                cell.clear();
                quoted = true;
            }
            ',' => row.push(std::mem::take(&mut cell).trim().to_string()),
            '\r' => {}
            '\n' => {
                row.push(std::mem::take(&mut cell).trim().to_string());
                rows.push(std::mem::take(&mut row));
            }
            _ => cell.push(c),
        }
    }
    if !cell.is_empty() || !row.is_empty() {
        row.push(cell.trim().to_string());
        rows.push(row);
    }
    rows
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
    let needle: Vec<u8> = "EncryptionInfo"
        .encode_utf16()
        .flat_map(u16::to_le_bytes)
        .collect();
    bytes.windows(needle.len()).any(|w| w == needle.as_slice())
}

fn cell_text(c: &Data) -> String {
    match c {
        Data::Empty => String::new(),
        Data::String(s) => s.trim().to_string(),
        Data::Int(i) => i.to_string(),
        Data::Float(f) if f.fract() == 0.0 && f.abs() < 1e15 => format!("{}", *f as i64),
        // 엑셀 날짜·시각 칸: "2025-03-12", "2025-03-12 10:20", 시각만이면 "10:20"
        Data::DateTime(d) => {
            let (y, mo, da, h, mi, _, _) = d.to_ymd_hms_milli();
            let v = d.as_f64();
            if d.is_duration() || (0.0..1.0).contains(&v) {
                format!("{h:02}:{mi:02}")
            } else if h == 0 && mi == 0 {
                format!("{y:04}-{mo:02}-{da:02}")
            } else {
                format!("{y:04}-{mo:02}-{da:02} {h:02}:{mi:02}")
            }
        }
        other => other.to_string().trim().to_string(),
    }
}

// ---------- 열 자동 인식 ----------

pub(crate) fn norm(s: &str) -> String {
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

pub(crate) fn column_values<'a>(
    sheet: &'a Sheet,
    start: usize,
    col: usize,
) -> impl Iterator<Item = &'a str> {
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

pub(crate) fn width(sheet: &Sheet) -> usize {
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

pub(crate) fn letter(mut i: usize) -> String {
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

/// 등록할 학생 목록 (PRD v0.4). 이름은 꼭 있어야 하고 학년·반·번호·성별은 열을 고르면 읽는다.
/// 이름이 없거나 맞지 않는 행은 조용히 건너뛴다 (2026-12-18 결정: 따로 표시하지 않음).
/// 같은 자리가 두 번 나오면 뒤의 것을 쓴다. 동명이인은 학년·반·번호로 구분한다.
pub fn students(
    session: &Session,
    mapping: &Mapping,
    school_year: i64,
) -> AppResult<Vec<StudentInput>> {
    let nm = mapping
        .name
        .ok_or(AppError::Validation { field: "mapping" })?;
    let mut out: Vec<StudentInput> = Vec::new();
    let mut seat_at: BTreeMap<(i64, i64, i64), usize> = BTreeMap::new();
    for row in session.sheet.rows.iter().skip(session.data_start) {
        let get = |i: Option<usize>| i.and_then(|i| row.get(i)).map(String::as_str).unwrap_or("");
        let input = StudentInput {
            school_year,
            grade: parse_int(get(mapping.grade)).filter(|g| (1..=6).contains(g)),
            class_no: parse_int(get(mapping.class_no)).filter(|c| (1..=30).contains(c)),
            number: parse_int(get(mapping.number)).filter(|n| (1..=99).contains(n)),
            name: clean_name(get(Some(nm))),
            sex: parse_sex(get(mapping.sex)),
        };
        let Ok(valid) = validate(&input) else {
            continue;
        };
        match valid.seat() {
            Some(seat) => match seat_at.get(&seat) {
                Some(&i) => out[i] = valid,
                None => {
                    seat_at.insert(seat, out.len());
                    out.push(valid);
                }
            },
            None => {
                if !out.contains(&valid) {
                    out.push(valid);
                }
            }
        }
    }
    Ok(out)
}

/// 새 학년도 명부: 작년 학생 가운데 같은 이름이고 학년이 하나 아래인 후보 (FR-B07)
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Ask {
    /// 등록 목록 안 위치
    pub key: usize,
    pub student: StudentInput,
    pub candidates: Vec<Student>,
}

/// ③ 확인 화면에 보여 줄 잇기 결과
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct LinkPlan {
    /// 작년 학년도 명부가 있는지 (없으면 잇기 안내를 보이지 않음)
    pub has_prev_year: bool,
    pub linked: usize,
    pub fresh: usize,
    pub ask: Vec<Ask>,
    /// 학년별 등록 인원 (학년 빈 칸은 0)
    pub by_grade: Vec<(i64, usize)>,
}

/// 작년 학생과 잇기를 미리 정한다. 돌려주는 links[i]는 i번째 학생이 이어질 작년 학생.
/// - 같은 이름 + 학년이 하나 아래(학년을 모르면 학년 상관없이)인 작년 학생이 한 명이면 자동으로 잇는다.
/// - 여럿이거나 두 학생이 같은 작년 학생을 가리키면 확인 화면에서 고른다.
/// - 이미 작년 학생과 이어진 올해 학생은 그대로 둔다.
pub fn plan_links(
    conn: &Connection,
    list: &[StudentInput],
) -> AppResult<(Vec<Option<i64>>, LinkPlan)> {
    let mut by_grade: BTreeMap<i64, usize> = BTreeMap::new();
    for s in list {
        *by_grade.entry(s.grade.unwrap_or(0)).or_default() += 1;
    }
    let by_grade = by_grade.into_iter().collect();
    let Some(year) = list.first().map(|s| s.school_year) else {
        return Ok((
            Vec::new(),
            LinkPlan {
                has_prev_year: false,
                linked: 0,
                fresh: 0,
                ask: Vec::new(),
                by_grade,
            },
        ));
    };
    let prev_year = year - 1;
    let has_prev_year: bool = conn.query_row(
        "SELECT EXISTS (SELECT 1 FROM student WHERE school_year = ?1)",
        [prev_year],
        |r| r.get(0),
    )?;
    let mut links: Vec<Option<i64>> = vec![None; list.len()];
    if !has_prev_year {
        let fresh = list.len();
        return Ok((
            links,
            LinkPlan {
                has_prev_year,
                linked: 0,
                fresh,
                ask: Vec::new(),
                by_grade,
            },
        ));
    }
    // 이미 다른 올해 학생과 이어진 작년 학생은 후보에서 뺀다
    let taken: BTreeSet<i64> = {
        let mut stmt = conn.prepare(
            "SELECT prev_id FROM student WHERE school_year = ?1 AND prev_id IS NOT NULL",
        )?;
        let rows = stmt.query_map([year], |r| r.get(0))?;
        rows.collect::<Result<_, _>>()?
    };
    let mut cand_stmt = conn.prepare(&format!(
        "SELECT {COLUMNS} FROM student WHERE school_year = ?1 AND name = ?2
           AND (?3 IS NULL OR grade = ?3 - 1) ORDER BY {}",
        seat_order("")
    ))?;
    let mut cands: Vec<Vec<Student>> = Vec::with_capacity(list.len());
    let mut already: Vec<bool> = Vec::with_capacity(list.len());
    for s in list {
        let linked_now = existing_prev(conn, s)?;
        already.push(linked_now.is_some());
        let rows = cand_stmt.query_map((prev_year, &s.name, s.grade), row_to_student)?;
        let c: Vec<Student> = rows
            .collect::<Result<Vec<_>, _>>()?
            .into_iter()
            .filter(|c| !taken.contains(&c.id) || Some(c.id) == linked_now)
            .collect();
        cands.push(c);
    }
    // 자동으로 이을 후보가 둘 이상의 올해 학생에게 겹치면 둘 다 묻는다
    let mut claim: BTreeMap<i64, usize> = BTreeMap::new();
    for (i, c) in cands.iter().enumerate() {
        if !already[i] && c.len() == 1 {
            *claim.entry(c[0].id).or_default() += 1;
        }
    }
    let (mut linked, mut fresh, mut ask) = (0, 0, Vec::new());
    for (i, c) in cands.into_iter().enumerate() {
        if already[i] {
            linked += 1;
            continue;
        }
        match c.len() {
            0 => fresh += 1,
            1 if claim[&c[0].id] == 1 => {
                links[i] = Some(c[0].id);
                linked += 1;
            }
            _ => ask.push(Ask {
                key: i,
                student: list[i].clone(),
                candidates: c,
            }),
        }
    }
    Ok((
        links,
        LinkPlan {
            has_prev_year,
            linked,
            fresh,
            ask,
            by_grade,
        },
    ))
}

/// 이 줄과 맞춰질 올해 학생이 이미 작년 학생과 이어져 있으면 그 작년 학생
fn existing_prev(conn: &Connection, s: &StudentInput) -> AppResult<Option<i64>> {
    Ok(match find_existing(conn, s)? {
        Some(id) => conn.query_row("SELECT prev_id FROM student WHERE id = ?1", [id], |r| {
            r.get(0)
        })?,
        None => None,
    })
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct CommitResult {
    pub created: usize,
    pub updated: usize,
    pub linked: usize,
}

/// 확인 화면에서 고른 것: key번째 학생을 prev_id 작년 학생과 잇는다 (None = 새 학생)
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
pub struct Choice {
    pub key: usize,
    pub prev_id: Option<i64>,
}

/// 한 트랜잭션으로 등록하고 작년 학생과 잇는다. 중간에 실패하면 아무것도 바뀌지 않는다.
pub fn commit(
    conn: &mut Connection,
    list: &[StudentInput],
    choices: &[Choice],
) -> AppResult<CommitResult> {
    let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let (mut links, _) = plan_links(&tx, list)?;
    for c in choices {
        if let Some(slot) = links.get_mut(c.key) {
            *slot = c.prev_id;
        }
    }
    // 한 작년 학생은 올해 한 학생과만 잇는다 (동명이인 3명 이상에서 겹쳐 고른 경우, 앞 줄을 남김)
    let mut seen = std::collections::BTreeSet::new();
    for slot in links.iter_mut() {
        if let Some(p) = *slot {
            if !seen.insert(p) {
                *slot = None;
            }
        }
    }
    let now = now_ms();
    let mut r = CommitResult {
        created: 0,
        updated: 0,
        linked: 0,
    };
    for (i, s) in list.iter().enumerate() {
        let (id, created) = upsert(&tx, s, now)?;
        if created {
            r.created += 1;
        } else {
            r.updated += 1;
        }
        if let Some(prev) = links.get(i).copied().flatten() {
            set_prev(&tx, id, Some(prev))?;
            r.linked += 1;
        }
    }
    tx.commit()?;
    Ok(r)
}

// ---------- 다른 가져오기(약품, 기존 기록)와 함께 쓰는 것 ----------

/// 앞쪽 행 가운데 matcher가 알아보는 제목이 가장 많은 행 (min개 미만이면 없음)
pub(crate) fn header_row_by(
    sheet: &Sheet,
    min: usize,
    matcher: impl Fn(&str) -> bool,
) -> Option<usize> {
    let (idx, score) = sheet
        .rows
        .iter()
        .take(HEADER_SCAN)
        .enumerate()
        .map(|(i, r)| (i, r.iter().filter(|h| matcher(h)).count()))
        .max_by_key(|&(i, s)| (s, std::cmp::Reverse(i)))?;
    (score >= min).then_some(idx)
}

/// ② 열 확인 화면에 보낼 열 목록 (제목, 예시 값 3개)과 데이터 줄 수
pub(crate) fn columns_of(sheet: &Sheet, start: usize) -> (Vec<Column>, usize) {
    let header_row = start.checked_sub(1);
    let columns = (0..width(sheet))
        .map(|c| Column {
            index: c,
            letter: letter(c),
            header: header_row
                .and_then(|h| sheet.rows[h].get(c).cloned())
                .unwrap_or_default(),
            samples: column_values(sheet, start, c)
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
    (columns, row_count)
}

/// 파일 이름만 (경로는 화면에 보내지 않는다)
pub(crate) fn file_name_of(path: &Path) -> String {
    path.file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("파일")
        .to_string()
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
    fn reads_seats_and_sex_from_a_full_roster() {
        let (opened, session) = open(neis_like(), "x".into());
        let rows = students(&session, &opened.suggested, 2026).unwrap();
        let names: Vec<_> = rows.iter().map(|r| r.name.as_str()).collect();
        assert_eq!(names, ["가상하늘", "가상현", "가상예린", "번호없음"]);
        assert_eq!(rows[0].seat(), Some((2, 3, 15)));
        assert_eq!(rows[1].sex, Some(Sex::M));
        assert_eq!(rows[2].seat(), Some((2, 3, 17)), "2.0도 2학년");
        assert_eq!((rows[3].grade, rows[3].number), (Some(2), None));
    }

    #[test]
    fn a_names_only_sheet_is_enough() {
        let s = sheet(&[&["이름"], &["가상하늘"], &["가상현"], &[""], &["가상별"]]);
        let (opened, session) = open(s, "x".into());
        assert_eq!(opened.suggested.name, Some(0));
        let p = students(&session, &opened.suggested, 2026).unwrap();
        assert_eq!(p.len(), 3, "빈 줄은 건너뜀");

        // 두 번 가져와도 늘지 않는다 (AC-07)
        let mut c = db();
        assert_eq!(
            commit(&mut c, &p, &[]).unwrap(),
            CommitResult {
                created: 3,
                updated: 0,
                linked: 0
            }
        );
        assert_eq!(
            commit(&mut c, &p, &[]).unwrap(),
            CommitResult {
                created: 0,
                updated: 3,
                linked: 0
            }
        );
        assert_eq!(list(&c, 2026, true).unwrap().len(), 3);
    }

    #[test]
    fn same_names_in_a_file_are_kept_apart_by_seat() {
        let s = sheet(&[
            &["학년", "반", "번호", "이름"],
            &["1", "1", "3", "가상민준"],
            &["1", "2", "3", "가상민준"],
            &["1", "2", "3", "가상민준"],
        ]);
        let (opened, session) = open(s, "x".into());
        let p = students(&session, &opened.suggested, 2026).unwrap();
        assert_eq!(p.len(), 2, "같은 자리는 한 명");
        let mut c = db();
        assert_eq!(commit(&mut c, &p, &[]).unwrap().created, 2);
    }

    fn year_input(year: i64, g: i64, cl: i64, n: i64, name: &str) -> StudentInput {
        let mut s = input(g, cl, n, name);
        s.school_year = year;
        s
    }

    #[test]
    fn three_same_names_ask_each_and_one_last_year_student_links_once() {
        let mut c = db();
        let a = create(&c, &year_input(2026, 2, 1, 7, "가상민준")).unwrap();
        let b = create(&c, &year_input(2026, 2, 2, 8, "가상민준")).unwrap();
        create(&c, &year_input(2026, 2, 3, 9, "가상민준")).unwrap();
        let list = vec![
            year_input(2027, 3, 1, 2, "가상민준"),
            year_input(2027, 3, 2, 4, "가상민준"),
            year_input(2027, 3, 3, 6, "가상민준"),
        ];
        let (_, plan) = plan_links(&c, &list).unwrap();
        assert_eq!((plan.linked, plan.fresh, plan.ask.len()), (0, 0, 3));
        assert!(plan.ask.iter().all(|x| x.candidates.len() == 3));
        // 같은 작년 학생을 두 줄에서 고르면 앞 줄만 잇는다
        let pick = |key, id| Choice {
            key,
            prev_id: Some(id),
        };
        let r = commit(
            &mut c,
            &list,
            &[pick(0, a.id), pick(1, a.id), pick(2, b.id)],
        )
        .unwrap();
        assert_eq!(r.linked, 2);
    }

    #[test]
    fn new_school_year_links_last_year_students() {
        let mut c = db();
        let a = create(&c, &year_input(2026, 2, 3, 15, "가상하늘")).unwrap();
        create(&c, &year_input(2026, 2, 1, 1, "가상별")).unwrap();
        let b2 = create(&c, &year_input(2026, 2, 2, 2, "가상별")).unwrap();
        create(&c, &year_input(2026, 5, 1, 1, "가상현")).unwrap();
        let list = vec![
            year_input(2027, 3, 1, 8, "가상하늘"), // 한 명 → 자동
            year_input(2027, 3, 2, 4, "가상별"),   // 두 명 → 물음
            year_input(2027, 3, 4, 1, "가상현"),   // 작년 5학년뿐 → 새 학생
            year_input(2027, 1, 1, 1, "가상새"),   // 새로 온 학생
        ];
        let (links, plan) = plan_links(&c, &list).unwrap();
        assert!(plan.has_prev_year);
        assert_eq!((plan.linked, plan.fresh, plan.ask.len()), (1, 2, 1));
        assert_eq!(links[0], Some(a.id));
        assert_eq!(plan.ask[0].key, 1);
        assert_eq!(plan.ask[0].candidates.len(), 2);
        assert_eq!(plan.by_grade, vec![(1, 1), (3, 3)]);

        let r = commit(
            &mut c,
            &list,
            &[Choice {
                key: 1,
                prev_id: Some(b2.id),
            }],
        )
        .unwrap();
        assert_eq!(
            r,
            CommitResult {
                created: 4,
                updated: 0,
                linked: 2
            }
        );
        let now = crate::students::list(&c, 2027, true).unwrap();
        let star = now.iter().find(|s| s.name == "가상별").unwrap();
        assert_eq!(crate::students::past_ids(&c, star.id).unwrap(), [b2.id]);

        // 같은 파일을 다시 가져와도 잇기는 그대로, 더 묻지 않는다
        let (_, again) = plan_links(&c, &list).unwrap();
        assert_eq!((again.linked, again.ask.len()), (2, 0));
    }

    #[test]
    fn two_students_claiming_one_last_year_student_are_asked() {
        let c = db();
        create(&c, &year_input(2026, 1, 1, 1, "가상하늘")).unwrap();
        let list = vec![
            year_input(2027, 2, 1, 1, "가상하늘"),
            year_input(2027, 2, 2, 1, "가상하늘"),
        ];
        let (links, plan) = plan_links(&c, &list).unwrap();
        assert_eq!(links, [None, None]);
        assert_eq!(plan.ask.len(), 2);
    }

    #[test]
    fn first_school_year_has_nothing_to_link() {
        let c = db();
        let (_, plan) = plan_links(&c, &[year_input(2026, 1, 1, 1, "가")]).unwrap();
        assert!(!plan.has_prev_year);
        assert_eq!((plan.linked, plan.fresh), (0, 1));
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
        // 명부 없이 시작해 바로 추가한 학생은 같은 자리면 새로 만들지 않는다 (AC-08)
        let mut c = db();
        let before = create(&c, &input(2, 3, 15, "가상하늘")).unwrap();
        let (opened, session) = open(neis_like(), "x".into());
        let rows = students(&session, &opened.suggested, 2026).unwrap();
        assert_eq!(
            commit(&mut c, &rows, &[]).unwrap(),
            CommitResult {
                created: 3,
                updated: 1,
                linked: 0
            }
        );
        let all = list(&c, 2026, true).unwrap();
        assert_eq!(all.len(), 4);
        let kept = all.iter().find(|s| s.id == before.id).unwrap();
        assert_eq!(kept.number, Some(15), "예전 값은 지우지 않음");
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
        let path =
            Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/encrypted_roster.xlsx");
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
