//! 상담 기록 저장과 임시 저장 (PRD FR-C01·C02·C09, FR-G04, FR-G08 · Tech Spec T5, T7, T11).

use rusqlite::{Connection, OptionalExtension, TransactionBehavior};
use serde::{Deserialize, Serialize};

use crate::app_error::{AppError, AppResult};
use crate::students::{COLUMNS, Student, now_ms, row_to_student, row_to_student_at};

pub const COMPLAINT_MAX: usize = 100;
pub const BODY_MAX: usize = 4000;
pub const MEMO_MAX: usize = 500;
/// 임시 저장 내용 크기 한도 (상담 내용 4,000자 + 여유)
pub const DRAFT_MAX_BYTES: usize = 64 * 1024;

// ---- 분류·조치 목록 ----

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Lookup {
    pub id: i64,
    pub name: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum LookupKind {
    Category,
    Action,
}

impl LookupKind {
    pub(crate) fn table(self) -> &'static str {
        match self {
            LookupKind::Category => "category",
            LookupKind::Action => "action",
        }
    }
}

/// 사용 중인 분류·조치 (정렬 순서대로)
pub fn lookup_active(conn: &Connection, kind: LookupKind) -> AppResult<Vec<Lookup>> {
    let mut stmt = conn.prepare(&format!(
        "SELECT id, name FROM {} WHERE active = 1 ORDER BY sort_order, id",
        kind.table()
    ))?;
    let rows = stmt.query_map([], |r| {
        Ok(Lookup {
            id: r.get(0)?,
            name: r.get(1)?,
        })
    })?;
    Ok(rows.collect::<Result<_, _>>()?)
}

// ---- 저장 ----

#[derive(Debug, Clone, Deserialize)]
pub struct NewRecord {
    pub student_ids: Vec<i64>,
    /// UTC epoch ms (T8)
    pub occurred_at: i64,
    pub category_ids: Vec<i64>,
    pub chief_complaint: Option<String>,
    pub body: String,
    pub action_ids: Vec<i64>,
    pub action_memo: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Created {
    pub record_ids: Vec<i64>,
    pub group_id: Option<String>,
}

fn dedup(ids: &[i64]) -> Vec<i64> {
    let mut out: Vec<i64> = Vec::new();
    for &id in ids {
        if !out.contains(&id) {
            out.push(id);
        }
    }
    out
}

/// 앞뒤 공백을 지우고 비면 None
fn opt_text(s: &Option<String>) -> Option<String> {
    s.as_deref()
        .map(str::trim)
        .filter(|t| !t.is_empty())
        .map(str::to_string)
}

/// 2000-01-01 ~ 2100-01-01 (UTC ms)
const MIN_MS: i64 = 946_684_800_000;
const MAX_MS: i64 = 4_102_444_800_000;

fn all_exist(conn: &Connection, sql: &str, ids: &[i64]) -> AppResult<bool> {
    let mut stmt = conn.prepare(sql)?;
    for id in ids {
        if !stmt.exists([id])? {
            return Ok(false);
        }
    }
    Ok(true)
}

/// sql의 ?1 = 각 id, ?2 = keep
fn all_exist_keep(conn: &Connection, sql: &str, ids: &[i64], keep: i64) -> AppResult<bool> {
    let mut stmt = conn.prepare(sql)?;
    for id in ids {
        if !stmt.exists([*id, keep])? {
            return Ok(false);
        }
    }
    Ok(true)
}

/// 검증을 마친 기록 내용 (학생 제외). 저장·수정이 함께 쓴다.
pub(crate) struct Fields {
    pub occurred_at: i64,
    pub categories: Vec<i64>,
    pub complaint: Option<String>,
    pub body: String,
    pub actions: Vec<i64>,
    pub memo: Option<String>,
}

pub(crate) fn clean_fields(
    occurred_at: i64,
    category_ids: &[i64],
    chief_complaint: &Option<String>,
    body: &str,
    action_ids: &[i64],
    action_memo: &Option<String>,
) -> AppResult<Fields> {
    let f = Fields {
        occurred_at,
        categories: dedup(category_ids),
        complaint: opt_text(chief_complaint),
        body: body.trim().to_string(),
        actions: dedup(action_ids),
        memo: opt_text(action_memo),
    };
    let fail = |field| Err(AppError::Validation { field });
    if !(MIN_MS..MAX_MS).contains(&f.occurred_at) {
        return fail("occurred_at");
    }
    if f.categories.is_empty() {
        return fail("categories");
    }
    if f.complaint
        .as_ref()
        .is_some_and(|c| c.chars().count() > COMPLAINT_MAX)
    {
        return fail("chief_complaint");
    }
    if f.body.is_empty() || f.body.chars().count() > BODY_MAX {
        return fail("body");
    }
    if f.memo
        .as_ref()
        .is_some_and(|m| m.chars().count() > MEMO_MAX)
    {
        return fail("action_memo");
    }
    Ok(f)
}

/// 분류·조치가 모두 있고 사용 중인지. 고치는 기록(keep)에 이미 붙어 있던 것은 꺼져 있어도 둔다.
/// 새 기록은 keep = 0 (그런 id는 없다).
pub(crate) fn check_lookups(conn: &Connection, f: &Fields, keep: i64) -> AppResult<()> {
    if !all_exist_keep(
        conn,
        "SELECT 1 FROM category c WHERE c.id = ?1 AND (c.active = 1 OR EXISTS
           (SELECT 1 FROM record_category rc WHERE rc.record_id = ?2 AND rc.category_id = c.id))",
        &f.categories,
        keep,
    )? {
        return Err(AppError::Validation {
            field: "categories",
        });
    }
    if !all_exist_keep(
        conn,
        "SELECT 1 FROM action a WHERE a.id = ?1 AND (a.active = 1 OR EXISTS
           (SELECT 1 FROM record_action ra WHERE ra.record_id = ?2 AND ra.action_id = a.id))",
        &f.actions,
        keep,
    )? {
        return Err(AppError::Validation { field: "actions" });
    }
    Ok(())
}

/// 상담 기록 저장. 학생이 여럿이면 학생마다 한 건씩 같은 group_id로 만든다 (G04, T11).
/// 한 트랜잭션이라 중간에 실패하면 아무것도 남지 않고, 성공하면 임시 저장을 지운다.
pub fn create(conn: &mut Connection, r: &NewRecord) -> AppResult<Created> {
    let students = dedup(&r.student_ids);
    if students.is_empty() || students.len() > 30 {
        return Err(AppError::Validation { field: "students" });
    }
    let f = clean_fields(
        r.occurred_at,
        &r.category_ids,
        &r.chief_complaint,
        &r.body,
        &r.action_ids,
        &r.action_memo,
    )?;

    let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
    if !all_exist(&tx, "SELECT 1 FROM student WHERE id = ?1", &students)? {
        return Err(AppError::Validation { field: "students" });
    }
    check_lookups(&tx, &f, 0)?;
    let group_id = (students.len() > 1).then(new_group_id).transpose()?;
    let now = now_ms();
    let mut record_ids = Vec::with_capacity(students.len());
    {
        let mut ins = tx.prepare(
            "INSERT INTO counseling_record
               (student_id, occurred_at, chief_complaint, body, action_memo, group_id, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?7)",
        )?;
        let mut cat =
            tx.prepare("INSERT INTO record_category (record_id, category_id) VALUES (?1, ?2)")?;
        let mut act =
            tx.prepare("INSERT INTO record_action (record_id, action_id) VALUES (?1, ?2)")?;
        for sid in &students {
            ins.execute((
                sid,
                f.occurred_at,
                &f.complaint,
                &f.body,
                &f.memo,
                &group_id,
                now,
            ))?;
            let rid = tx.last_insert_rowid();
            for c in &f.categories {
                cat.execute((rid, c))?;
            }
            for a in &f.actions {
                act.execute((rid, a))?;
            }
            record_ids.push(rid);
        }
    }
    tx.execute("DELETE FROM draft", [])?;
    tx.commit()?;
    Ok(Created {
        record_ids,
        group_id,
    })
}

fn new_group_id() -> AppResult<String> {
    let mut b = [0u8; 16];
    getrandom::fill(&mut b).map_err(|_| AppError::Storage)?;
    Ok(hex::encode(b))
}

// ---- 기록 읽기 (일지 목록·학생 이력·휴지통이 함께 쓴다) ----

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct RecordRow {
    pub id: i64,
    pub occurred_at: i64,
    pub student: Student,
    pub categories: Vec<String>,
    pub category_ids: Vec<i64>,
    pub chief_complaint: Option<String>,
    pub body: String,
    pub actions: Vec<String>,
    pub action_ids: Vec<i64>,
    pub action_memo: Option<String>,
    pub created_at: i64,
    pub updated_at: i64,
    pub deleted_at: Option<i64>,
}

fn pairs_of(conn: &Connection, sql: &str, rid: i64) -> AppResult<(Vec<i64>, Vec<String>)> {
    let mut stmt = conn.prepare_cached(sql)?;
    let rows = stmt.query_map([rid], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?)))?;
    let mut ids = Vec::new();
    let mut names = Vec::new();
    for row in rows {
        let (i, n) = row?;
        ids.push(i);
        names.push(n);
    }
    Ok((ids, names))
}

/// 기록 + 학생 + 분류·조치. where_sql은 r(기록)·s(학생) 별칭을 쓴다.
pub(crate) fn select_rows(
    conn: &Connection,
    where_sql: &str,
    params: &[&dyn rusqlite::ToSql],
    order_sql: &str,
    limit: i64,
) -> AppResult<Vec<RecordRow>> {
    let cols = COLUMNS
        .split(", ")
        .map(|c| format!("s.{c}"))
        .collect::<Vec<_>>()
        .join(", ");
    let mut stmt = conn.prepare(&format!(
        "SELECT r.id, r.occurred_at, r.chief_complaint, r.body, r.action_memo, r.created_at, r.updated_at, r.deleted_at, {cols}
         FROM counseling_record r JOIN student s ON s.id = r.student_id
         WHERE {where_sql}
         ORDER BY {order_sql} LIMIT {limit}"
    ))?;
    let rows = stmt.query_map(params, |r| {
        let student = row_to_student_at(r, 8)?;
        Ok((
            r.get::<_, i64>(0)?,
            r.get(1)?,
            r.get(2)?,
            r.get(3)?,
            r.get(4)?,
            r.get(5)?,
            r.get(6)?,
            r.get(7)?,
            student,
        ))
    })?;
    let mut out = Vec::new();
    for row in rows {
        let (
            id,
            occurred_at,
            chief_complaint,
            body,
            action_memo,
            created_at,
            updated_at,
            deleted_at,
            student,
        ) = row?;
        let (category_ids, categories) = pairs_of(
            conn,
            "SELECT c.id, c.name FROM record_category rc JOIN category c ON c.id = rc.category_id
             WHERE rc.record_id = ?1 ORDER BY c.sort_order, c.id",
            id,
        )?;
        let (action_ids, actions) = pairs_of(
            conn,
            "SELECT a.id, a.name FROM record_action ra JOIN action a ON a.id = ra.action_id
             WHERE ra.record_id = ?1 ORDER BY a.sort_order, a.id",
            id,
        )?;
        out.push(RecordRow {
            id,
            occurred_at,
            student,
            categories,
            category_ids,
            chief_complaint,
            body,
            actions,
            action_ids,
            action_memo,
            created_at,
            updated_at,
            deleted_at,
        });
    }
    Ok(out)
}

/// [from, to) 사이 기록, 최근 것부터. 경계는 화면이 PC 시간대의 하루로 계산해 넘긴다.
pub fn in_range(conn: &Connection, from: i64, to: i64) -> AppResult<Vec<RecordRow>> {
    select_rows(
        conn,
        "r.deleted_at IS NULL AND r.occurred_at >= ?1 AND r.occurred_at < ?2",
        &[&from, &to],
        "r.occurred_at DESC, r.id DESC",
        5000,
    )
}

// ---- 임시 저장 (draft 1행) ----

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Draft {
    pub step: i64,
    /// 화면이 만든 JSON 문자열 (암호화 DB 안에만 둔다)
    pub payload: String,
    pub updated_at: i64,
}

pub fn draft_get(conn: &Connection) -> AppResult<Option<Draft>> {
    Ok(conn
        .query_row(
            "SELECT step, payload, updated_at FROM draft WHERE id = 1",
            [],
            |r| {
                Ok(Draft {
                    step: r.get(0)?,
                    payload: r.get(1)?,
                    updated_at: r.get(2)?,
                })
            },
        )
        .optional()?)
}

pub fn draft_save(conn: &Connection, step: i64, payload: &str) -> AppResult<()> {
    if !(1..=6).contains(&step) {
        return Err(AppError::Validation { field: "step" });
    }
    if payload.len() > DRAFT_MAX_BYTES
        || serde_json::from_str::<serde_json::Value>(payload).is_err()
    {
        return Err(AppError::Validation { field: "payload" });
    }
    conn.execute(
        "INSERT INTO draft (id, step, payload, updated_at) VALUES (1, ?1, ?2, ?3)
         ON CONFLICT(id) DO UPDATE SET step = excluded.step, payload = excluded.payload, updated_at = excluded.updated_at",
        (step, payload, now_ms()),
    )?;
    Ok(())
}

pub fn draft_clear(conn: &Connection) -> AppResult<()> {
    conn.execute("DELETE FROM draft", [])?;
    Ok(())
}

/// 학생 한 명 (기록 화면에서 임시 저장을 되살릴 때 학생 정보 확인)
pub fn students_by_ids(conn: &Connection, ids: &[i64]) -> AppResult<Vec<Student>> {
    let mut stmt = conn.prepare(&format!("SELECT {COLUMNS} FROM student WHERE id = ?1"))?;
    let mut out = Vec::new();
    for id in ids {
        if let Some(s) = stmt.query_row([id], row_to_student).optional()? {
            out.push(s);
        }
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::students::create as add_student;
    use crate::students::tests::{db, input};

    const T: i64 = 1_797_552_000_000; // 2026-12-18 (UTC 기준 근처, 테스트용 고정값)

    fn base(c: &Connection) -> NewRecord {
        let s = add_student(c, &input(2, 3, 15, "김하늘")).unwrap();
        let cats = lookup_active(c, LookupKind::Category).unwrap();
        let acts = lookup_active(c, LookupKind::Action).unwrap();
        NewRecord {
            student_ids: vec![s.id],
            occurred_at: T,
            category_ids: vec![cats[0].id],
            chief_complaint: Some(" 두통 ".into()),
            body: "  3교시에 두통을 호소함.  ".into(),
            action_ids: vec![acts[1].id, acts[0].id],
            action_memo: Some("   ".into()),
        }
    }

    #[test]
    fn default_lookups_are_in_order() {
        let c = db();
        let cats: Vec<String> = lookup_active(&c, LookupKind::Category)
            .unwrap()
            .into_iter()
            .map(|l| l.name)
            .collect();
        assert_eq!(cats[0], "신체 증상");
        assert_eq!(cats.last().unwrap(), "기타");
        assert_eq!(lookup_active(&c, LookupKind::Action).unwrap().len(), 8);
    }

    #[test]
    fn saves_one_record_with_categories_and_actions() {
        let mut c = db();
        let r = base(&c);
        let out = create(&mut c, &r).unwrap();
        assert_eq!(out.record_ids.len(), 1);
        assert_eq!(out.group_id, None);
        let rows = in_range(&c, T, T + 1).unwrap();
        assert_eq!(rows.len(), 1);
        let row = &rows[0];
        assert_eq!(row.student.name, "김하늘");
        assert_eq!(row.chief_complaint.as_deref(), Some("두통"));
        assert_eq!(row.body, "3교시에 두통을 호소함.");
        assert_eq!(row.action_memo, None);
        assert_eq!(row.categories, ["신체 증상"]);
        // 조치는 목록 순서대로
        assert_eq!(row.actions, ["교실 복귀", "보건실 안정"]);
    }

    #[test]
    fn several_students_get_one_record_each_with_a_group() {
        let mut c = db();
        let mut r = base(&c);
        let b = add_student(&c, &input(2, 3, 2, "김한결")).unwrap();
        let d = add_student(&c, &input(1, 4, 11, "정민서")).unwrap();
        r.student_ids.extend([b.id, d.id, b.id]);
        let out = create(&mut c, &r).unwrap();
        assert_eq!(out.record_ids.len(), 3, "중복 학생은 한 번만");
        let g = out.group_id.clone().unwrap();
        assert_eq!(g.len(), 32);
        let n: i64 = c
            .query_row(
                "SELECT count(*) FROM counseling_record WHERE group_id = ?1",
                [&g],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(n, 3);
        assert_eq!(in_range(&c, T, T + 1).unwrap().len(), 3);
    }

    #[test]
    fn required_fields_are_checked_and_nothing_is_saved() {
        let mut c = db();
        let r = base(&c);
        let check = |c: &mut Connection, f: &dyn Fn(&mut NewRecord), field: &'static str| {
            let mut x = r.clone();
            f(&mut x);
            assert_eq!(
                create(c, &x).unwrap_err(),
                AppError::Validation { field },
                "{field}"
            );
        };
        check(&mut c, &|x| x.student_ids.clear(), "students");
        check(&mut c, &|x| x.student_ids = vec![9999], "students");
        check(&mut c, &|x| x.category_ids.clear(), "categories");
        check(&mut c, &|x| x.category_ids = vec![9999], "categories");
        check(&mut c, &|x| x.action_ids = vec![9999], "actions");
        check(&mut c, &|x| x.body = "   ".into(), "body");
        check(&mut c, &|x| x.body = "가".repeat(BODY_MAX + 1), "body");
        check(
            &mut c,
            &|x| x.chief_complaint = Some("가".repeat(COMPLAINT_MAX + 1)),
            "chief_complaint",
        );
        check(
            &mut c,
            &|x| x.action_memo = Some("가".repeat(MEMO_MAX + 1)),
            "action_memo",
        );
        check(&mut c, &|x| x.occurred_at = 0, "occurred_at");
        let n: i64 = c
            .query_row("SELECT count(*) FROM counseling_record", [], |r| r.get(0))
            .unwrap();
        assert_eq!(n, 0);
        // 경계값은 저장된다
        let mut ok = r.clone();
        ok.body = "가".repeat(BODY_MAX);
        ok.chief_complaint = Some("가".repeat(COMPLAINT_MAX));
        ok.action_memo = Some("가".repeat(MEMO_MAX));
        ok.action_ids.clear();
        assert!(create(&mut c, &ok).is_ok());
    }

    #[test]
    fn inactive_category_cannot_be_used() {
        let mut c = db();
        let r = base(&c);
        c.execute(
            "UPDATE category SET active = 0 WHERE id = ?1",
            [r.category_ids[0]],
        )
        .unwrap();
        assert_eq!(
            create(&mut c, &r).unwrap_err(),
            AppError::Validation {
                field: "categories"
            }
        );
        assert!(
            lookup_active(&c, LookupKind::Category)
                .unwrap()
                .iter()
                .all(|l| l.id != r.category_ids[0])
        );
    }

    #[test]
    fn saving_clears_the_draft_but_a_failed_save_keeps_it() {
        let mut c = db();
        let r = base(&c);
        draft_save(&c, 4, r#"{"body":"작성 중"}"#).unwrap();
        let mut bad = r.clone();
        bad.body.clear();
        assert!(create(&mut c, &bad).is_err());
        assert!(draft_get(&c).unwrap().is_some(), "실패하면 입력 유지 (C09)");
        create(&mut c, &r).unwrap();
        assert!(draft_get(&c).unwrap().is_none());
    }

    #[test]
    fn draft_round_trip_and_limits() {
        let c = db();
        assert!(draft_get(&c).unwrap().is_none());
        draft_save(&c, 2, r#"{"a":1}"#).unwrap();
        draft_save(&c, 3, r#"{"a":2}"#).unwrap();
        let d = draft_get(&c).unwrap().unwrap();
        assert_eq!((d.step, d.payload.as_str()), (3, r#"{"a":2}"#));
        assert_eq!(
            draft_save(&c, 7, "{}").unwrap_err(),
            AppError::Validation { field: "step" }
        );
        assert_eq!(
            draft_save(&c, 1, "not json").unwrap_err(),
            AppError::Validation { field: "payload" }
        );
        let big = format!(r#"{{"b":"{}"}}"#, "a".repeat(DRAFT_MAX_BYTES));
        assert_eq!(
            draft_save(&c, 1, &big).unwrap_err(),
            AppError::Validation { field: "payload" }
        );
        draft_clear(&c).unwrap();
        assert!(draft_get(&c).unwrap().is_none());
    }

    #[test]
    fn range_excludes_deleted_and_outside_records() {
        let mut c = db();
        let mut r = base(&c);
        create(&mut c, &r).unwrap();
        r.occurred_at = T - 1;
        create(&mut c, &r).unwrap();
        r.occurred_at = T + 10;
        let later = create(&mut c, &r).unwrap();
        c.execute(
            "UPDATE counseling_record SET deleted_at = 1 WHERE id = ?1",
            [later.record_ids[0]],
        )
        .unwrap();
        let rows = in_range(&c, T, T + 100).unwrap();
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].occurred_at, T);
    }

    #[test]
    fn recent_students_follow_latest_counseling() {
        let mut c = db();
        let mut r = base(&c);
        create(&mut c, &r).unwrap();
        let b = add_student(&c, &input(1, 1, 1, "가상학생")).unwrap();
        r.student_ids = vec![b.id];
        r.occurred_at = T + 5;
        create(&mut c, &r).unwrap();
        let names: Vec<String> = crate::search::recent(&c)
            .unwrap()
            .into_iter()
            .map(|s| s.name)
            .collect();
        assert_eq!(names, ["가상학생", "김하늘"]);
        assert_eq!(crate::search::search(&c, "", 2026).unwrap().len(), 2);
    }
}
