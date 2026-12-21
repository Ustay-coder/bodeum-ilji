//! 기존 상담 기록 가져오기 (PRD v0.4 FR-I, UI-12). 엑셀·csv에서 한 줄에 상담 한 건.
//!
//! ① 파일 ② 열 확인 ③ 확인. 특정 프로그램 전용 형식 변환은 하지 않는다.
//! - 학생: 그 날짜의 학년도 명부에서 학년·반·번호·이름으로 찾고, 없으면 새 학생으로 만든다.
//! - 분류·조치: 목록에 없는 이름은 추가가 기본, "기타로 넣기"를 고르면 기타로 (원래 이름은 글로 남김).
//! - 같은 일시·학생·주호소는 한 번만 들어간다 (다시 가져와도 겹치지 않음).
//! - 한 번 가져온 것은 묶음으로 되돌릴 수 있다 (그 묶음이 만든 학생도, 다른 기록이 없으면 지움).

use std::collections::{BTreeMap, BTreeSet};

use rusqlite::{Connection, OptionalExtension, Transaction, TransactionBehavior};
use serde::{Deserialize, Serialize};

use crate::app_error::{AppError, AppResult};
use crate::chosung::chosung as chosung_of;
use crate::records::{BODY_MAX, COMPLAINT_MAX, MEMO_MAX};
use crate::roster_import::{Column, Sheet, columns_of, header_row_by, norm, parse_int};
use crate::school_year::school_year_of;
use crate::students::{clean_name, now_ms};

/// 한 파일에서 읽을 최대 줄 수 (여러 해 일지도 들어가게)
pub const MAX_ROWS: usize = 50_000;

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct RecMapping {
    pub date: Option<usize>,
    pub time: Option<usize>,
    pub grade: Option<usize>,
    pub class_no: Option<usize>,
    pub number: Option<usize>,
    pub name: Option<usize>,
    pub category: Option<usize>,
    pub complaint: Option<usize>,
    pub content: Option<usize>,
    pub action: Option<usize>,
}

const H: [&[&str]; 10] = [
    &[
        "날짜",
        "일자",
        "날자",
        "상담일",
        "상담일자",
        "방문일",
        "방문일자",
        "내원일",
        "내원일자",
        "일시",
        "상담일시",
        "방문일시",
        "년월일",
    ],
    &[
        "시간",
        "시각",
        "방문시간",
        "상담시간",
        "내원시간",
        "방문시각",
        "상담시각",
    ],
    &["학년"],
    &["반", "학급"],
    &["번호", "출석번호", "번", "학생번호"],
    &["이름", "성명", "학생명", "학생이름", "학생성명", "학생"],
    &[
        "분류",
        "구분",
        "상담분류",
        "유형",
        "종류",
        "질환",
        "질환분류",
        "질병",
        "질병분류",
        "영역",
    ],
    &["주호소", "증상", "주증상", "호소", "주요증상", "증세"],
    &[
        "상담내용",
        "내용",
        "상담",
        "기록",
        "상세내용",
        "관찰내용",
        "처치내용",
    ],
    &[
        "조치",
        "처치",
        "처리",
        "조치사항",
        "조치내용",
        "처치사항",
        "결과",
    ],
];

fn header_field(h: &str) -> Option<usize> {
    let h = norm(h);
    H.iter().position(|w| w.contains(&h.as_str()))
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct RecOpened {
    pub file_name: String,
    pub row_count: usize,
    pub columns: Vec<Column>,
    pub suggested: RecMapping,
}

#[derive(Debug, Clone)]
pub struct RecSession {
    pub sheet: Sheet,
    pub data_start: usize,
    pub file_name: String,
}

pub fn open(sheet: Sheet, file_name: String) -> (RecOpened, RecSession) {
    let header = header_row_by(&sheet, 2, |h| header_field(h).is_some());
    let start = header.map_or(0, |h| h + 1);
    let mut m = RecMapping::default();
    if let Some(h) = header {
        for (col, text) in sheet.rows[h].iter().enumerate() {
            let slot = match header_field(text) {
                Some(0) => &mut m.date,
                Some(1) => &mut m.time,
                Some(2) => &mut m.grade,
                Some(3) => &mut m.class_no,
                Some(4) => &mut m.number,
                Some(5) => &mut m.name,
                Some(6) => &mut m.category,
                Some(7) => &mut m.complaint,
                Some(8) => &mut m.content,
                Some(9) => &mut m.action,
                _ => continue,
            };
            if slot.is_none() {
                *slot = Some(col);
            }
        }
    }
    let (columns, row_count) = columns_of(&sheet, start);
    (
        RecOpened {
            file_name: file_name.clone(),
            row_count,
            columns,
            suggested: m,
        },
        RecSession {
            sheet,
            data_start: start,
            file_name,
        },
    )
}

// ---------- 날짜·시각 읽기 ----------

/// "2025-03-12", "2025.3.12", "2025. 3. 12.", "2025/3/12", "20250312", "25.3.12", "2025년 3월 12일"
/// 뒤에 시각이 붙어 있으면 함께 ("2025-03-12 10:20")
pub type Ymd = (i32, u32, u32);
pub type Hm = (u32, u32);

pub fn parse_date(s: &str) -> Option<(Ymd, Option<Hm>)> {
    let s = s.trim();
    if s.is_empty() {
        return None;
    }
    // 숫자 덩어리로 나눈다
    let mut nums: Vec<(String, usize)> = Vec::new();
    let mut cur = String::new();
    let mut end = 0;
    for (i, c) in s.char_indices() {
        if c.is_ascii_digit() {
            cur.push(c);
            end = i + 1;
        } else if !cur.is_empty() {
            nums.push((std::mem::take(&mut cur), end));
        }
    }
    if !cur.is_empty() {
        nums.push((cur, end));
    }
    let (y, m, d, rest_at) = match nums.as_slice() {
        [(one, at), ..] if one.len() == 8 => (
            one[..4].parse().ok()?,
            one[4..6].parse().ok()?,
            one[6..].parse().ok()?,
            *at,
        ),
        [(a, _), (b, _), (c, at), ..] => {
            let mut y: i32 = a.parse().ok()?;
            if a.len() <= 2 {
                y += 2000;
            }
            (y, b.parse().ok()?, c.parse().ok()?, *at)
        }
        _ => return None,
    };
    if !(2000..=2099).contains(&y) || !(1..=12).contains(&m) || !(1..=days_in(y, m)).contains(&d) {
        return None;
    }
    let rest = &s[rest_at..];
    let time = if rest.trim().trim_start_matches('.').trim().is_empty() {
        None
    } else {
        parse_time(rest)
    };
    Some(((y, m, d), time))
}

/// "10:20", "10:20:00", "오후 1:05", "1:05 PM", "10시 20분", "10시", "1020"
pub fn parse_time(s: &str) -> Option<(u32, u32)> {
    let t = s.trim();
    if t.is_empty() {
        return None;
    }
    let lower = t.to_lowercase();
    let pm = lower.contains("오후") || lower.contains("pm");
    let am = lower.contains("오전") || lower.contains("am");
    let nums: Vec<u32> = lower
        .split(|c: char| !c.is_ascii_digit())
        .filter(|x| !x.is_empty())
        .filter_map(|x| x.parse().ok())
        .collect();
    let digits: String = lower.chars().filter(char::is_ascii_digit).collect();
    let (mut h, mi) = match nums.as_slice() {
        [hm] if digits.len() == 4 && !lower.contains('시') => (hm / 100, hm % 100),
        [h] => (*h, 0),
        [h, m, ..] => (*h, *m),
        _ => return None,
    };
    if pm && h < 12 {
        h += 12;
    }
    if am && h == 12 {
        h = 0;
    }
    (h < 24 && mi < 60).then_some((h, mi))
}

fn days_in(y: i32, m: u32) -> u32 {
    match m {
        2 if (y % 4 == 0 && y % 100 != 0) || y % 400 == 0 => 29,
        2 => 28,
        4 | 6 | 9 | 11 => 30,
        _ => 31,
    }
}

/// 1970-01-01부터 날 수 (그레고리력)
fn days_from_civil(y: i32, m: u32, d: u32) -> i64 {
    let y = i64::from(if m <= 2 { y - 1 } else { y });
    let era = y.div_euclid(400);
    let yoe = y - era * 400;
    let m = i64::from(m);
    let doy = (153 * (if m > 2 { m - 3 } else { m + 9 }) + 2) / 5 + i64::from(d) - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146_097 + doe - 719_468
}

/// PC 시간대의 그 날 그 시각 → UTC ms. tz_offset_min은 화면의 Date.getTimezoneOffset() (한국 -540)
pub fn local_ms((y, m, d): (i32, u32, u32), (h, mi): (u32, u32), tz_offset_min: i64) -> i64 {
    let local =
        days_from_civil(y, m, d) * 86_400_000 + i64::from(h) * 3_600_000 + i64::from(mi) * 60_000;
    local + tz_offset_min * 60_000
}

// ---------- 줄 읽기 ----------

#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord)]
struct Who {
    year: i64,
    grade: Option<i64>,
    class_no: Option<i64>,
    number: Option<i64>,
    name: String,
}

#[derive(Debug, Clone)]
struct Row {
    at: i64,
    who: Who,
    categories: Vec<String>,
    complaint: Option<String>,
    body: String,
    actions: Vec<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct Skipped {
    pub no_date: usize,
    pub no_name: usize,
    pub no_content: usize,
}

/// "내과, 외과" "내과·외과" "내과/외과" → 둘
fn split_names(s: &str) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for p in s.split([',', '·', '/', ';', '\n', '、']) {
        let n = clean_name(p);
        if !n.is_empty() && !out.contains(&n) {
            out.push(n);
        }
    }
    out
}

fn rows(session: &RecSession, m: &RecMapping, tz: i64) -> AppResult<(Vec<Row>, Skipped)> {
    let (Some(dc), Some(nc)) = (m.date, m.name) else {
        return Err(AppError::Validation { field: "mapping" });
    };
    let mut out = Vec::new();
    let mut sk = Skipped::default();
    for r in session.sheet.rows.iter().skip(session.data_start) {
        if r.iter().all(|v| v.is_empty()) {
            continue;
        }
        let get = |i: Option<usize>| i.and_then(|i| r.get(i)).map(|v| v.trim()).unwrap_or("");
        let Some((ymd, t_in_date)) = parse_date(get(Some(dc))) else {
            sk.no_date += 1;
            continue;
        };
        let name = clean_name(get(Some(nc)));
        if name.is_empty() || name.chars().count() > 30 {
            sk.no_name += 1;
            continue;
        }
        let hm = parse_time(get(m.time)).or(t_in_date).unwrap_or((12, 0));
        let complaint_raw = get(m.complaint).to_string();
        let content = get(m.content).to_string();
        let action_raw = get(m.action).to_string();
        // 상담 내용이 비어 있으면 주호소, 그것도 없으면 조치를 내용으로
        let body = [&content, &complaint_raw, &action_raw]
            .into_iter()
            .find(|x| !x.is_empty())
            .cloned();
        let Some(body) = body else {
            sk.no_content += 1;
            continue;
        };
        let opt = |i: Option<usize>| parse_int(get(i)).filter(|v| (1..=99).contains(v));
        out.push(Row {
            at: local_ms(ymd, hm, tz),
            who: Who {
                year: i64::from(school_year_of(ymd.0, ymd.1)),
                // 학생 표의 범위(학년 1~6, 반 1~30)를 넘으면 비워 둔다
                grade: opt(m.grade).filter(|g| *g <= 6),
                class_no: opt(m.class_no).filter(|c| *c <= 30),
                number: opt(m.number),
                name,
            },
            categories: split_names(get(m.category)),
            complaint: (!complaint_raw.is_empty())
                .then(|| complaint_raw.chars().take(COMPLAINT_MAX).collect()),
            body: body.chars().take(BODY_MAX - 40).collect(),
            actions: split_names(&action_raw),
        });
    }
    Ok((out, sk))
}

/// 같은 일시(분)·학생·주호소면 같은 기록 (FNV-1a 64비트, 이름을 그대로 두지 않음)
fn import_key(r: &Row) -> String {
    let w = &r.who;
    let text = format!(
        "{}|{}|{:?}|{:?}|{:?}|{}|{}",
        r.at / 60_000,
        w.year,
        w.grade,
        w.class_no,
        w.number,
        w.name,
        r.complaint.as_deref().unwrap_or("")
    );
    let mut h: u64 = 0xcbf2_9ce4_8422_2325;
    for b in text.as_bytes() {
        h ^= u64::from(*b);
        h = h.wrapping_mul(0x0100_0000_01b3);
    }
    format!("{h:016x}")
}

/// 명부에서 학생 찾기: 학년·반·번호·이름이 다 맞으면 그 학생, 아니면 그 학년도 같은 이름이
/// 한 명이면 그 학생 (적힌 학년·반·번호가 다르면 아님). 없으면 None (새 학생).
fn find_student(conn: &Connection, w: &Who) -> AppResult<Option<i64>> {
    let mut stmt = conn.prepare_cached(
        "SELECT id, grade, class_no, number FROM student WHERE school_year = ?1 AND name = ?2 ORDER BY id",
    )?;
    type Cand = (i64, Option<i64>, Option<i64>, Option<i64>);
    let cands: Vec<Cand> = stmt
        .query_map((w.year, &w.name), |r| {
            Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?))
        })?
        .collect::<Result<_, _>>()?;
    let fits = |v: Option<i64>, c: Option<i64>| v.is_none() || c.is_none() || v == c;
    let ok: Vec<i64> = cands
        .iter()
        .filter(|(_, g, c, n)| fits(w.grade, *g) && fits(w.class_no, *c) && fits(w.number, *n))
        .map(|x| x.0)
        .collect();
    if let Some(exact) = cands.iter().find(|(_, g, c, n)| {
        w.grade.is_some() && *g == w.grade && *c == w.class_no && *n == w.number
    }) {
        return Ok(Some(exact.0));
    }
    Ok((ok.len() == 1).then(|| ok[0]))
}

fn seat_taken(
    conn: &Connection,
    year: i64,
    grade: i64,
    class_no: i64,
    number: i64,
) -> AppResult<bool> {
    let mut stmt = conn.prepare_cached(
        "SELECT 1 FROM student WHERE school_year = ?1 AND grade = ?2 AND class_no = ?3 AND number = ?4 LIMIT 1",
    )?;
    Ok(stmt.exists((year, grade, class_no, number))?)
}

fn lookup_map(conn: &Connection, table: &str) -> AppResult<BTreeMap<String, i64>> {
    let mut stmt = conn.prepare(&format!(
        "SELECT id, name FROM {table} ORDER BY active DESC, sort_order"
    ))?;
    let rows = stmt.query_map([], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?)))?;
    let mut m = BTreeMap::new();
    for x in rows {
        let (id, name) = x?;
        m.entry(name.replace(' ', "")).or_insert(id);
    }
    Ok(m)
}

fn dup_exists(conn: &Connection, key: &str) -> AppResult<bool> {
    let mut stmt = conn.prepare_cached(
        "SELECT 1 FROM counseling_record WHERE import_key = ?1 AND deleted_at IS NULL LIMIT 1",
    )?;
    Ok(stmt.exists([key])?)
}

// ---------- ③ 확인 ----------

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct RecPlan {
    pub total: usize,
    pub from: Option<i64>,
    pub to: Option<i64>,
    /// 명부 학생과 이은 기록 수
    pub linked: usize,
    /// 새로 만들 학생 수
    pub new_students: usize,
    pub new_categories: Vec<String>,
    pub new_actions: Vec<String>,
    pub skipped: Skipped,
    /// 이미 있는 기록(또는 파일 안에서 겹친 줄)이라 넣지 않는 수
    pub duplicates: usize,
}

struct Planned {
    rows: Vec<Row>,
    plan: RecPlan,
}

fn plan_rows(
    conn: &Connection,
    session: &RecSession,
    m: &RecMapping,
    tz: i64,
) -> AppResult<Planned> {
    let (all, skipped) = rows(session, m, tz)?;
    let cats = lookup_map(conn, "category")?;
    let acts = lookup_map(conn, "action")?;
    let mut seen = BTreeSet::new();
    let mut keep = Vec::new();
    let mut duplicates = 0;
    let mut new_students: BTreeSet<Who> = BTreeSet::new();
    let mut known: BTreeMap<Who, bool> = BTreeMap::new();
    let mut linked = 0;
    let mut nc: Vec<String> = Vec::new();
    let mut na: Vec<String> = Vec::new();
    for r in all {
        let key = import_key(&r);
        if !seen.insert(key.clone()) || dup_exists(conn, &key)? {
            duplicates += 1;
            continue;
        }
        let found = match known.get(&r.who) {
            Some(&f) => f,
            None => {
                let f = find_student(conn, &r.who)?.is_some();
                known.insert(r.who.clone(), f);
                f
            }
        };
        if found {
            linked += 1;
        } else {
            new_students.insert(r.who.clone());
        }
        for c in &r.categories {
            if !cats.contains_key(&c.replace(' ', "")) && !nc.contains(c) {
                nc.push(c.clone());
            }
        }
        for a in &r.actions {
            if !acts.contains_key(&a.replace(' ', "")) && !na.contains(a) {
                na.push(a.clone());
            }
        }
        keep.push(r);
    }
    let plan = RecPlan {
        total: keep.len(),
        from: keep.iter().map(|r| r.at).min(),
        to: keep.iter().map(|r| r.at).max(),
        linked,
        new_students: new_students.len(),
        new_categories: nc,
        new_actions: na,
        skipped,
        duplicates,
    };
    Ok(Planned { rows: keep, plan })
}

pub fn plan(
    conn: &Connection,
    session: &RecSession,
    m: &RecMapping,
    tz: i64,
) -> AppResult<RecPlan> {
    Ok(plan_rows(conn, session, m, tz)?.plan)
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct RecCommit {
    pub batch_id: i64,
    pub records: usize,
    pub students: usize,
    /// 가져온 기록의 처음·마지막 일시 (일지 목록을 그 기간으로 연다)
    pub from: i64,
    pub to: i64,
}

/// 목록에 없는 이름을 더하거나(add) 기타로. 더할 수 없으면(20자 넘음, 50개 다 참) 기타로.
fn resolve_lookup(
    tx: &Transaction<'_>,
    table: &str,
    map: &mut BTreeMap<String, i64>,
    name: &str,
    add: bool,
) -> AppResult<Option<i64>> {
    let k = name.replace(' ', "");
    if let Some(&id) = map.get(&k) {
        return Ok(Some(id));
    }
    if add && name.chars().count() <= crate::lookups::NAME_MAX {
        let n: i64 = tx.query_row(&format!("SELECT count(*) FROM {table}"), [], |r| r.get(0))?;
        if n < crate::lookups::ITEMS_MAX {
            tx.execute(
                &format!(
                    "INSERT INTO {table} (name, sort_order, active)
                     VALUES (?1, (SELECT coalesce(max(sort_order), 0) + 1 FROM {table}), 1)"
                ),
                [name],
            )?;
            let id = tx.last_insert_rowid();
            map.insert(k, id);
            return Ok(Some(id));
        }
    }
    Ok(None)
}

fn other_id(tx: &Transaction<'_>, table: &str, map: &mut BTreeMap<String, i64>) -> AppResult<i64> {
    match resolve_lookup(tx, table, map, "기타", true)? {
        Some(id) => Ok(id),
        None => Ok(tx.query_row(
            &format!("SELECT id FROM {table} ORDER BY sort_order LIMIT 1"),
            [],
            |r| r.get(0),
        )?),
    }
}

/// 한 트랜잭션으로 가져온다. 묶음(import_batch) 하나로 남긴다.
pub fn commit(
    conn: &mut Connection,
    session: &RecSession,
    m: &RecMapping,
    tz: i64,
    add_categories: bool,
    add_actions: bool,
) -> AppResult<RecCommit> {
    let Planned { rows, .. } = plan_rows(conn, session, m, tz)?;
    if rows.is_empty() {
        return Err(AppError::Validation { field: "empty" });
    }
    let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let now = now_ms();
    tx.execute(
        "INSERT INTO import_batch (file_name, record_count, student_count, created_at) VALUES (?1, 0, 0, ?2)",
        (&session.file_name, now),
    )?;
    let batch = tx.last_insert_rowid();
    let mut cats = lookup_map(&tx, "category")?;
    let mut acts = lookup_map(&tx, "action")?;
    let mut students: BTreeMap<Who, i64> = BTreeMap::new();
    let mut created = 0;
    for r in &rows {
        let sid = match students.get(&r.who) {
            Some(&id) => id,
            None => {
                let id = match find_student(&tx, &r.who)? {
                    Some(id) => id,
                    None => {
                        let w = &r.who;
                        // 그 학년·반·번호에 이름이 다른 학생이 이미 있으면 (전학·오타 등)
                        // 번호만 비우고 새 학생으로 넣는다. 같은 자리 두 명은 표가 막는다.
                        let number = match (w.grade, w.class_no, w.number) {
                            (Some(g), Some(c), Some(n)) if seat_taken(&tx, w.year, g, c, n)? => {
                                None
                            }
                            _ => w.number,
                        };
                        // 지난 학년도 학생은 졸업·전출을 몰라 재학으로 둔다
                        tx.execute(
                            "INSERT INTO student (school_year, grade, class_no, number, name, name_chosung, sex, status,
                               created_at, updated_at, import_batch_id)
                             VALUES (?1, ?2, ?3, ?4, ?5, ?6, NULL, 'enrolled', ?7, ?7, ?8)",
                            (w.year, w.grade, w.class_no, number, &w.name, chosung_of(&w.name), now, batch),
                        )?;
                        created += 1;
                        tx.last_insert_rowid()
                    }
                };
                students.insert(r.who.clone(), id);
                id
            }
        };
        let mut body = r.body.clone();
        let mut cat_ids: Vec<i64> = Vec::new();
        let mut lost_cats: Vec<&str> = Vec::new();
        for c in &r.categories {
            match resolve_lookup(&tx, "category", &mut cats, c, add_categories)? {
                Some(id) if !cat_ids.contains(&id) => cat_ids.push(id),
                Some(_) => {}
                None => lost_cats.push(c),
            }
        }
        if cat_ids.is_empty() || !lost_cats.is_empty() {
            let o = other_id(&tx, "category", &mut cats)?;
            if !cat_ids.contains(&o) {
                cat_ids.push(o);
            }
        }
        if !lost_cats.is_empty() {
            body.push_str(&format!(" (원래 분류: {})", lost_cats.join(", ")));
            body = body.chars().take(BODY_MAX).collect();
        }
        let mut act_ids: Vec<i64> = Vec::new();
        let mut memo: Vec<&str> = Vec::new();
        for a in &r.actions {
            match resolve_lookup(&tx, "action", &mut acts, a, add_actions)? {
                Some(id) if !act_ids.contains(&id) => act_ids.push(id),
                Some(_) => {}
                None => memo.push(a),
            }
        }
        if !memo.is_empty() {
            let o = other_id(&tx, "action", &mut acts)?;
            if !act_ids.contains(&o) {
                act_ids.push(o);
            }
        }
        let memo: Option<String> =
            (!memo.is_empty()).then(|| memo.join(", ").chars().take(MEMO_MAX).collect());
        tx.execute(
            "INSERT INTO counseling_record (student_id, occurred_at, chief_complaint, body, action_memo,
               created_at, updated_at, import_batch_id, import_key)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6, ?7, ?8)",
            (sid, r.at, &r.complaint, &body, &memo, now, batch, import_key(r)),
        )?;
        let rid = tx.last_insert_rowid();
        for c in &cat_ids {
            tx.execute(
                "INSERT INTO record_category (record_id, category_id) VALUES (?1, ?2)",
                (rid, c),
            )?;
        }
        for a in &act_ids {
            tx.execute(
                "INSERT INTO record_action (record_id, action_id) VALUES (?1, ?2)",
                (rid, a),
            )?;
        }
    }
    tx.execute(
        "UPDATE import_batch SET record_count = ?1, student_count = ?2 WHERE id = ?3",
        (rows.len() as i64, created as i64, batch),
    )?;
    tx.commit()?;
    Ok(RecCommit {
        batch_id: batch,
        records: rows.len(),
        students: created,
        from: rows.iter().map(|r| r.at).min().unwrap_or(now),
        to: rows.iter().map(|r| r.at).max().unwrap_or(now),
    })
}

// ---------- 가져온 묶음 (설정 › 기존 기록 가져오기) ----------

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Batch {
    pub id: i64,
    pub file_name: String,
    pub record_count: i64,
    pub student_count: i64,
    pub created_at: i64,
    /// 지금 남아 있는 기록 수 (지운 것 빼고)
    pub remaining: i64,
}

pub fn batches(conn: &Connection) -> AppResult<Vec<Batch>> {
    let mut stmt = conn.prepare(
        "SELECT b.id, b.file_name, b.record_count, b.student_count, b.created_at,
           (SELECT count(*) FROM counseling_record r WHERE r.import_batch_id = b.id AND r.deleted_at IS NULL)
         FROM import_batch b WHERE b.undone_at IS NULL ORDER BY b.created_at DESC, b.id DESC",
    )?;
    let rows = stmt.query_map([], |r| {
        Ok(Batch {
            id: r.get(0)?,
            file_name: r.get(1)?,
            record_count: r.get(2)?,
            student_count: r.get(3)?,
            created_at: r.get(4)?,
            remaining: r.get(5)?,
        })
    })?;
    Ok(rows.collect::<Result<_, _>>()?)
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Undone {
    pub records: usize,
    pub students: usize,
}

/// 묶음 되돌리기: 그 묶음으로 들어온 기록(휴지통 것까지)을 지우고, 그 묶음이 만든 학생 가운데
/// 다른 기록이 없는 학생도 지운다. 가져오며 더한 분류·조치는 남긴다 (다른 기록에 쓰였을 수 있음).
pub fn undo(conn: &mut Connection, id: i64) -> AppResult<Undone> {
    let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let open: Option<i64> = tx
        .query_row(
            "SELECT id FROM import_batch WHERE id = ?1 AND undone_at IS NULL",
            [id],
            |r| r.get(0),
        )
        .optional()?;
    if open.is_none() {
        return Err(AppError::NotFound);
    }
    let records = tx.execute(
        "DELETE FROM counseling_record WHERE import_batch_id = ?1",
        [id],
    )?;
    let students = tx.execute(
        "DELETE FROM student WHERE import_batch_id = ?1
           AND NOT EXISTS (SELECT 1 FROM counseling_record r WHERE r.student_id = student.id)
           AND NOT EXISTS (SELECT 1 FROM student s2 WHERE s2.prev_id = student.id)",
        [id],
    )?;
    tx.execute(
        "UPDATE import_batch SET undone_at = ?1 WHERE id = ?2",
        (now_ms(), id),
    )?;
    tx.commit()?;
    Ok(Undone { records, students })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::students::tests::db;
    use crate::students::{self, StudentInput};

    fn sheet(rows: &[&[&str]]) -> Sheet {
        Sheet {
            rows: rows
                .iter()
                .map(|r| r.iter().map(|s| s.to_string()).collect())
                .collect(),
        }
    }

    const KST: i64 = -540;

    #[test]
    fn reads_many_date_and_time_shapes() {
        assert_eq!(parse_date("2025-03-12"), Some(((2025, 3, 12), None)));
        assert_eq!(parse_date("2025.3.12"), Some(((2025, 3, 12), None)));
        assert_eq!(parse_date("2025. 3. 12."), Some(((2025, 3, 12), None)));
        assert_eq!(parse_date("25/3/12"), Some(((2025, 3, 12), None)));
        assert_eq!(parse_date("20250312"), Some(((2025, 3, 12), None)));
        assert_eq!(parse_date("2025년 3월 12일"), Some(((2025, 3, 12), None)));
        assert_eq!(
            parse_date("2025-03-12 10:20"),
            Some(((2025, 3, 12), Some((10, 20))))
        );
        assert_eq!(parse_date("2025-02-30"), None);
        assert_eq!(parse_date("3월 12일"), None);
        assert_eq!(parse_date(""), None);
        assert_eq!(parse_time("10:20"), Some((10, 20)));
        assert_eq!(parse_time("13:05:00"), Some((13, 5)));
        assert_eq!(parse_time("오후 1:05"), Some((13, 5)));
        assert_eq!(parse_time("1:05 PM"), Some((13, 5)));
        assert_eq!(parse_time("10시 20분"), Some((10, 20)));
        assert_eq!(parse_time("10시"), Some((10, 0)));
        assert_eq!(parse_time("1020"), Some((10, 20)));
        assert_eq!(parse_time("25:00"), None);
        // 2025-03-12 10:20 KST = 01:20 UTC
        assert_eq!(local_ms((2025, 3, 12), (10, 20), KST), 1_741_742_400_000);
    }

    fn file() -> Sheet {
        sheet(&[
            &["보건일지"],
            &[
                "날짜", "시간", "학년", "반", "번호", "성명", "구분", "증상", "내용", "처치",
            ],
            &[
                "2025.3.12",
                "10:20",
                "3",
                "2",
                "8",
                "가상학생가",
                "내과",
                "복통",
                "점심 후 복통, 온찜질",
                "안정 후 복귀",
            ],
            &[
                "2025.3.12",
                "13:05",
                "1",
                "4",
                "11",
                "가상학생나",
                "외과",
                "찰과상",
                "무릎 찰과상 소독",
                "소독·밴드",
            ],
            &[
                "2025.3.13",
                "",
                "3",
                "2",
                "8",
                "가상학생가",
                "",
                "두통",
                "",
                "",
            ],
            &[
                "",
                "",
                "",
                "",
                "",
                "가상학생다",
                "내과",
                "",
                "날짜 없음",
                "",
            ],
            &["2025.3.14", "", "", "", "", "", "내과", "", "이름 없음", ""],
            &[
                "2025.3.12",
                "10:20",
                "3",
                "2",
                "8",
                "가상학생가",
                "내과",
                "복통",
                "같은 줄 한 번 더",
                "",
            ],
        ])
    }

    #[test]
    fn finds_columns_plans_and_imports_then_undoes() {
        let mut c = db();
        // 2025학년도 명부에 가상학생가가 있다
        students::create(
            &c,
            &StudentInput {
                school_year: 2025,
                grade: Some(3),
                class_no: Some(2),
                number: Some(8),
                name: "가상학생가".into(),
                sex: None,
            },
        )
        .unwrap();
        let (opened, session) = open(file(), "보건일지.xlsx".into());
        let m = opened.suggested;
        assert_eq!(
            (
                m.date,
                m.time,
                m.name,
                m.category,
                m.complaint,
                m.content,
                m.action
            ),
            (
                Some(0),
                Some(1),
                Some(5),
                Some(6),
                Some(7),
                Some(8),
                Some(9)
            )
        );
        let p = plan(&c, &session, &m, KST).unwrap();
        assert_eq!(p.total, 3);
        assert_eq!(p.linked, 2);
        assert_eq!(p.new_students, 1);
        assert_eq!(p.new_categories, ["내과", "외과"]);
        assert_eq!(p.new_actions, ["안정 후 복귀", "소독", "밴드"]);
        assert_eq!(
            p.skipped,
            Skipped {
                no_date: 1,
                no_name: 1,
                no_content: 0
            }
        );
        assert_eq!(p.duplicates, 1);

        let r = commit(&mut c, &session, &m, KST, true, false).unwrap();
        assert_eq!((r.records, r.students), (3, 1));
        // 분류는 더했고, 조치는 기타로 + 원래 이름은 조치 메모에
        let memo: Option<String> = c
            .query_row(
                "SELECT action_memo FROM counseling_record WHERE chief_complaint = '찰과상'",
                [],
                |x| x.get(0),
            )
            .unwrap();
        assert_eq!(memo.as_deref(), Some("소독, 밴드"));
        let cat: String = c
            .query_row(
                "SELECT c.name FROM record_category rc JOIN category c ON c.id = rc.category_id
                 JOIN counseling_record r ON r.id = rc.record_id WHERE r.chief_complaint = '두통'",
                [],
                |x| x.get(0),
            )
            .unwrap();
        assert_eq!(cat, "기타");
        // 내용이 비면 주호소가 내용, 시각이 없으면 12:00
        let (body, at): (String, i64) = c
            .query_row(
                "SELECT body, occurred_at FROM counseling_record WHERE chief_complaint = '두통'",
                [],
                |x| Ok((x.get(0)?, x.get(1)?)),
            )
            .unwrap();
        assert_eq!(body, "두통");
        assert_eq!(at, local_ms((2025, 3, 13), (12, 0), KST));

        // 다시 가져오면 모두 이미 있는 기록
        let again = plan(&c, &session, &m, KST).unwrap();
        assert_eq!((again.total, again.duplicates), (0, 4));

        let b = batches(&c).unwrap();
        assert_eq!(b.len(), 1);
        assert_eq!(
            (b[0].record_count, b[0].student_count, b[0].remaining),
            (3, 1, 3)
        );
        let u = undo(&mut c, b[0].id).unwrap();
        assert_eq!((u.records, u.students), (3, 1));
        assert!(batches(&c).unwrap().is_empty());
        let n: i64 = c
            .query_row("SELECT count(*) FROM student", [], |x| x.get(0))
            .unwrap();
        assert_eq!(n, 1, "명부에 있던 학생은 남는다");
        assert_eq!(plan(&c, &session, &m, KST).unwrap().total, 3);
    }

    #[test]
    fn same_name_in_the_roster_is_linked_only_when_it_is_one_student() {
        let c = db();
        for (g, cl, n) in [(2, 1, 3), (4, 2, 5)] {
            students::create(
                &c,
                &StudentInput {
                    school_year: 2025,
                    grade: Some(g),
                    class_no: Some(cl),
                    number: Some(n),
                    name: "가상동명".into(),
                    sex: None,
                },
            )
            .unwrap();
        }
        let who = |g: Option<i64>| Who {
            year: 2025,
            grade: g,
            class_no: None,
            number: None,
            name: "가상동명".into(),
        };
        assert_eq!(find_student(&c, &who(None)).unwrap(), None);
        assert!(find_student(&c, &who(Some(4))).unwrap().is_some());
        assert_eq!(find_student(&c, &who(Some(6))).unwrap(), None);
    }

    #[test]
    fn csv_in_cp949_and_quotes() {
        use crate::roster_import::{decode_text, parse_csv};
        let (bytes, _, _) =
            encoding_rs::EUC_KR.encode("날짜,성명,내용\r\n2025-03-12,가상학생,\"두통, 안정\"\r\n");
        let rows = parse_csv(&decode_text(&bytes));
        assert_eq!(rows[1], ["2025-03-12", "가상학생", "두통, 안정"]);
        let rows = parse_csv(&decode_text("\u{feff}a,\"b \"\"c\"\"\"\n".as_bytes()));
        assert_eq!(rows[0], ["a", "b \"c\""]);
    }

    #[test]
    fn new_student_on_a_taken_seat_and_out_of_range_class_still_import() {
        let mut c = db();
        // 명부의 2학년 3반 15번은 다른 이름
        students::create(
            &c,
            &StudentInput {
                school_year: 2026,
                grade: Some(2),
                class_no: Some(3),
                number: Some(15),
                name: "가상학생라".into(),
                sex: None,
            },
        )
        .unwrap();
        let s = sheet(&[
            &["날짜", "학년", "반", "번호", "이름", "구분", "내용"],
            &["2026.12.20", "2", "3", "15", "가상학생마", "정서", "상담"],
            &["2026.12.21", "8", "45", "3", "가상학생바", "정서", "상담"],
        ]);
        let (o, ss) = open(s, "a.xlsx".into());
        let r = commit(&mut c, &ss, &o.suggested, KST, true, true).unwrap();
        assert_eq!((r.records, r.students), (2, 2));
        let got: (Option<i64>, Option<i64>, Option<i64>) = c
            .query_row(
                "SELECT grade, class_no, number FROM student WHERE name = '가상학생마'",
                [],
                |x| Ok((x.get(0)?, x.get(1)?, x.get(2)?)),
            )
            .unwrap();
        assert_eq!(got, (Some(2), Some(3), None));
        let got: (Option<i64>, Option<i64>, Option<i64>) = c
            .query_row(
                "SELECT grade, class_no, number FROM student WHERE name = '가상학생바'",
                [],
                |x| Ok((x.get(0)?, x.get(1)?, x.get(2)?)),
            )
            .unwrap();
        assert_eq!(got, (None, None, Some(3)));
    }
}
