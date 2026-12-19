//! 일지 목록·기록 수정·휴지통·학생 이력·학생 명부 목록
//! (PRD FR-C07, C08, D01~D04, B01, B04 · Tech Spec G record_search, record_get/update,
//! record_delete/restore, trash_list, student_history · T12).

use rusqlite::{Connection, ToSql, TransactionBehavior};
use serde::{Deserialize, Serialize};

use crate::app_error::{AppError, AppResult};
use crate::chosung::chosung;
use crate::records::{RecordRow, check_lookups, clean_fields, select_rows};
use crate::search::like_escape;
use crate::students::{self, COLUMNS, Student, now_ms, row_to_student};

/// 휴지통 보관 기간 30일 (FR-C08)
pub const TRASH_KEEP_MS: i64 = 30 * 24 * 60 * 60 * 1000;
/// 한 번에 돌려주는 최대 기록 수. 넘으면 truncated
pub const SEARCH_LIMIT: usize = 2000;
pub const KEYWORD_MAX: usize = 50;

// ---- 일지 목록 검색 ----

#[derive(Debug, Clone, Default, Deserialize)]
pub struct Filter {
    /// [from, to) UTC ms. 화면이 PC 시간대의 날짜 경계로 계산한다.
    pub from: i64,
    pub to: i64,
    #[serde(default)]
    pub grades: Vec<i64>,
    #[serde(default)]
    pub classes: Vec<i64>,
    #[serde(default)]
    pub category_ids: Vec<i64>,
    #[serde(default)]
    pub action_ids: Vec<i64>,
    /// 학생 이름·주호소·상담 내용에서 찾는 말
    pub keyword: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct CategoryCount {
    pub id: i64,
    pub name: String,
    pub count: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct SearchResult {
    pub items: Vec<RecordRow>,
    pub total: i64,
    pub by_category: Vec<CategoryCount>,
    pub truncated: bool,
}

/// ids가 있으면 "… IN (?n, …)" 조건을 더한다. wrap은 자리표시자 목록을 받아 조건을 만든다.
fn add_in(
    w: &mut Vec<String>,
    p: &mut Vec<Box<dyn ToSql>>,
    ids: &[i64],
    wrap: impl Fn(&str) -> String,
) {
    if ids.is_empty() {
        return;
    }
    let start = p.len() + 1;
    let ph: Vec<String> = (0..ids.len()).map(|i| format!("?{}", start + i)).collect();
    w.push(wrap(&ph.join(", ")));
    for id in ids {
        p.push(Box::new(*id));
    }
}

/// 조건 → (WHERE 절, 값). 내보내기(S7)도 같은 함수를 쓴다.
pub(crate) fn filter_sql(f: &Filter) -> AppResult<(String, Vec<Box<dyn ToSql>>)> {
    if f.to <= f.from {
        return Err(AppError::Validation { field: "range" });
    }
    let too_many = |v: &Vec<i64>| v.len() > 50;
    if too_many(&f.grades)
        || too_many(&f.classes)
        || too_many(&f.category_ids)
        || too_many(&f.action_ids)
    {
        return Err(AppError::Validation { field: "filter" });
    }
    let mut w = vec![
        "r.deleted_at IS NULL".to_string(),
        "r.occurred_at >= ?1".to_string(),
        "r.occurred_at < ?2".to_string(),
    ];
    let mut p: Vec<Box<dyn ToSql>> = vec![Box::new(f.from), Box::new(f.to)];
    add_in(&mut w, &mut p, &f.grades, |ph| format!("s.grade IN ({ph})"));
    add_in(&mut w, &mut p, &f.classes, |ph| {
        format!("s.class_no IN ({ph})")
    });
    add_in(&mut w, &mut p, &f.category_ids, |ph| {
        format!(
            "EXISTS (SELECT 1 FROM record_category rc WHERE rc.record_id = r.id AND rc.category_id IN ({ph}))"
        )
    });
    add_in(&mut w, &mut p, &f.action_ids, |ph| {
        format!(
            "EXISTS (SELECT 1 FROM record_action ra WHERE ra.record_id = r.id AND ra.action_id IN ({ph}))"
        )
    });
    if let Some(k) = f
        .keyword
        .as_deref()
        .map(str::trim)
        .filter(|k| !k.is_empty())
    {
        if k.chars().count() > KEYWORD_MAX {
            return Err(AppError::Validation { field: "keyword" });
        }
        // 주호소·내용은 입력 그대로, 이름은 공백을 지우고 비교한다
        let i = p.len() + 1;
        let j = i + 1;
        w.push(format!(
            "(r.chief_complaint LIKE '%' || ?{i} || '%' ESCAPE '\\' OR r.body LIKE '%' || ?{i} || '%' ESCAPE '\\' \
             OR replace(s.name, ' ', '') LIKE '%' || ?{j} || '%' ESCAPE '\\')"
        ));
        p.push(Box::new(like_escape(k)));
        p.push(Box::new(like_escape(&k.replace(' ', ""))));
    }
    Ok((w.join(" AND "), p))
}

pub fn search(conn: &Connection, f: &Filter) -> AppResult<SearchResult> {
    let (where_sql, params) = filter_sql(f)?;
    let refs: Vec<&dyn ToSql> = params.iter().map(|b| b.as_ref()).collect();
    let from = "FROM counseling_record r JOIN student s ON s.id = r.student_id";
    let total: i64 = conn.query_row(
        &format!("SELECT count(*) {from} WHERE {where_sql}"),
        refs.as_slice(),
        |r| r.get(0),
    )?;
    let mut stmt = conn.prepare(&format!(
        "SELECT c.id, c.name, count(*) FROM record_category rc
         JOIN category c ON c.id = rc.category_id
         WHERE rc.record_id IN (SELECT r.id {from} WHERE {where_sql})
         GROUP BY c.id ORDER BY count(*) DESC, c.sort_order, c.id"
    ))?;
    let by_category = stmt
        .query_map(refs.as_slice(), |r| {
            Ok(CategoryCount {
                id: r.get(0)?,
                name: r.get(1)?,
                count: r.get(2)?,
            })
        })?
        .collect::<Result<_, _>>()?;
    let items = select_rows(
        conn,
        &where_sql,
        &refs,
        "r.occurred_at DESC, r.id DESC",
        SEARCH_LIMIT as i64,
    )?;
    Ok(SearchResult {
        truncated: (total as usize) > items.len(),
        items,
        total,
        by_category,
    })
}

// ---- 한 건 읽기·수정·삭제 ----

pub fn get(conn: &Connection, id: i64) -> AppResult<RecordRow> {
    select_rows(conn, "r.id = ?1", &[&id], "r.id", 1)?
        .pop()
        .ok_or(AppError::NotFound)
}

/// 고칠 수 있는 내용. 학생은 바꾸지 않는다 (다른 학생이면 지우고 새로 기록).
#[derive(Debug, Clone, Deserialize)]
pub struct RecordEdit {
    pub occurred_at: i64,
    pub category_ids: Vec<i64>,
    pub chief_complaint: Option<String>,
    pub body: String,
    pub action_ids: Vec<i64>,
    pub action_memo: Option<String>,
}

pub fn update(conn: &mut Connection, id: i64, e: &RecordEdit) -> AppResult<RecordRow> {
    let f = clean_fields(
        e.occurred_at,
        &e.category_ids,
        &e.chief_complaint,
        &e.body,
        &e.action_ids,
        &e.action_memo,
    )?;
    let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
    check_lookups(&tx, &f, id)?;
    let n = tx.execute(
        "UPDATE counseling_record SET occurred_at = ?1, chief_complaint = ?2, body = ?3, action_memo = ?4, updated_at = ?5
         WHERE id = ?6 AND deleted_at IS NULL",
        (f.occurred_at, &f.complaint, &f.body, &f.memo, now_ms(), id),
    )?;
    if n == 0 {
        return Err(AppError::NotFound);
    }
    tx.execute("DELETE FROM record_category WHERE record_id = ?1", [id])?;
    tx.execute("DELETE FROM record_action WHERE record_id = ?1", [id])?;
    for c in &f.categories {
        tx.execute(
            "INSERT INTO record_category (record_id, category_id) VALUES (?1, ?2)",
            (id, c),
        )?;
    }
    for a in &f.actions {
        tx.execute(
            "INSERT INTO record_action (record_id, action_id) VALUES (?1, ?2)",
            (id, a),
        )?;
    }
    tx.commit()?;
    get(conn, id)
}

/// 휴지통으로 (deleted_at만 기록, T12)
pub fn delete(conn: &Connection, id: i64) -> AppResult<()> {
    let n = conn.execute(
        "UPDATE counseling_record SET deleted_at = ?1 WHERE id = ?2 AND deleted_at IS NULL",
        (now_ms(), id),
    )?;
    if n == 0 {
        return Err(AppError::NotFound);
    }
    Ok(())
}

pub fn restore(conn: &Connection, id: i64) -> AppResult<()> {
    let n = conn.execute(
        "UPDATE counseling_record SET deleted_at = NULL WHERE id = ?1 AND deleted_at IS NOT NULL",
        [id],
    )?;
    if n == 0 {
        return Err(AppError::NotFound);
    }
    Ok(())
}

/// 휴지통 (최근에 지운 것부터)
pub fn trash_list(conn: &Connection) -> AppResult<Vec<RecordRow>> {
    select_rows(
        conn,
        "r.deleted_at IS NOT NULL",
        &[],
        "r.deleted_at DESC, r.id DESC",
        SEARCH_LIMIT as i64,
    )
}

/// 30일 지난 휴지통 기록을 완전히 지운다. 앱을 열 때 한 번 부른다 (T12).
pub fn purge_trash(conn: &Connection, now: i64) -> AppResult<usize> {
    Ok(conn.execute(
        "DELETE FROM counseling_record WHERE deleted_at IS NOT NULL AND deleted_at < ?1",
        [now - TRASH_KEEP_MS],
    )?)
}

// ---- 학생 이력 ----

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct History {
    pub student: Student,
    /// 이 학생과 지난 학년도에 이어진 학생의 기록까지 (최근 것부터). 기록마다 그때 학년·반·번호가 있다.
    pub records: Vec<RecordRow>,
    /// 이어진 지난 학년도 학생 (가까운 해부터)
    pub past: Vec<Student>,
}

pub fn student_history(conn: &Connection, student_id: i64) -> AppResult<History> {
    let student = students::get(conn, student_id)?;
    let past_ids = students::past_ids(conn, student_id)?;
    let ids: Vec<String> = std::iter::once(student_id)
        .chain(past_ids.iter().copied())
        .map(|i| i.to_string())
        .collect();
    let records = select_rows(
        conn,
        &format!(
            "r.deleted_at IS NULL AND r.student_id IN ({})",
            ids.join(",")
        ),
        &[],
        "r.occurred_at DESC, r.id DESC",
        SEARCH_LIMIT as i64,
    )?;
    let past = past_ids
        .into_iter()
        .map(|i| students::get(conn, i))
        .collect::<AppResult<_>>()?;
    Ok(History {
        student,
        records,
        past,
    })
}

// ---- 학생 명부 ----

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct RosterRow {
    pub student: Student,
    /// 이름 초성 (화면에서 초성 검색)
    pub chosung: String,
    pub count: i64,
    pub last_at: Option<i64>,
    pub last_complaint: Option<String>,
}

/// 학년도 명부 + 학생별 상담 건수·최근 상담. inactive가 true면 전출·졸업만.
pub fn roster(conn: &Connection, school_year: i64, inactive: bool) -> AppResult<Vec<RosterRow>> {
    let cols = COLUMNS
        .split(", ")
        .map(|c| format!("s.{c}"))
        .collect::<Vec<_>>()
        .join(", ");
    let mut stmt = conn.prepare(&format!(
        "SELECT {cols},
           (SELECT count(*) FROM counseling_record r WHERE r.student_id = s.id AND r.deleted_at IS NULL),
           (SELECT r.occurred_at FROM counseling_record r WHERE r.student_id = s.id AND r.deleted_at IS NULL
              ORDER BY r.occurred_at DESC LIMIT 1),
           (SELECT r.chief_complaint FROM counseling_record r WHERE r.student_id = s.id AND r.deleted_at IS NULL
              ORDER BY r.occurred_at DESC LIMIT 1)
         FROM student s
         WHERE s.school_year = ?1 AND ((?2 = 0 AND s.status = 'enrolled') OR (?2 = 1 AND s.status <> 'enrolled'))
         ORDER BY {}",
        crate::students::seat_order("s.")
    ))?;
    let rows = stmt.query_map((school_year, inactive as i64), |r| {
        let student = row_to_student(r)?;
        Ok(RosterRow {
            chosung: chosung(&student.name),
            student,
            count: r.get(8)?,
            last_at: r.get(9)?,
            last_complaint: r.get(10)?,
        })
    })?;
    Ok(rows.collect::<Result<_, _>>()?)
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct YearCount {
    pub school_year: i64,
    pub enrolled: i64,
    pub inactive: i64,
}

/// 명부가 있는 학년도 (최근 것부터)
pub fn school_years(conn: &Connection) -> AppResult<Vec<YearCount>> {
    let mut stmt = conn.prepare(
        "SELECT school_year, sum(status = 'enrolled'), sum(status <> 'enrolled')
         FROM student GROUP BY school_year ORDER BY school_year DESC",
    )?;
    let rows = stmt.query_map([], |r| {
        Ok(YearCount {
            school_year: r.get(0)?,
            enrolled: r.get(1)?,
            inactive: r.get(2)?,
        })
    })?;
    Ok(rows.collect::<Result<_, _>>()?)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::records::{LookupKind, NewRecord, create, lookup_active};
    use crate::students::tests::{db, input};
    use crate::students::{Status, create as add_student, set_status};

    const T: i64 = 1_797_552_000_000;
    const H: i64 = 60 * 60 * 1000;

    struct Seed {
        cats: Vec<i64>,
        acts: Vec<i64>,
        a: i64,
        b: i64,
    }

    fn seed(c: &mut Connection) -> Seed {
        let a = add_student(c, &input(2, 3, 15, "김하늘")).unwrap().id;
        let b = add_student(c, &input(1, 2, 7, "박서준")).unwrap().id;
        let cats = lookup_active(c, LookupKind::Category)
            .unwrap()
            .into_iter()
            .map(|l| l.id)
            .collect();
        let acts = lookup_active(c, LookupKind::Action)
            .unwrap()
            .into_iter()
            .map(|l| l.id)
            .collect();
        Seed { cats, acts, a, b }
    }

    fn rec(c: &mut Connection, sid: i64, at: i64, cat: i64, cc: &str, body: &str, act: i64) -> i64 {
        create(
            c,
            &NewRecord {
                student_ids: vec![sid],
                occurred_at: at,
                category_ids: vec![cat],
                chief_complaint: Some(cc.into()),
                body: body.into(),
                action_ids: vec![act],
                action_memo: None,
            },
        )
        .unwrap()
        .record_ids[0]
    }

    fn range(from: i64, to: i64) -> Filter {
        Filter {
            from,
            to,
            ..Default::default()
        }
    }

    #[test]
    fn filters_by_range_grade_class_category_action_and_counts() {
        let mut c = db();
        let s = seed(&mut c);
        rec(&mut c, s.a, T, s.cats[0], "두통", "머리가 아픔", s.acts[0]);
        rec(
            &mut c,
            s.a,
            T + H,
            s.cats[1],
            "불안",
            "시험 걱정",
            s.acts[6],
        );
        rec(
            &mut c,
            s.b,
            T + 2 * H,
            s.cats[0],
            "복통",
            "배가 아픔",
            s.acts[1],
        );
        rec(
            &mut c,
            s.b,
            T + 30 * H,
            s.cats[0],
            "두통",
            "다음 날",
            s.acts[0],
        );

        let r = search(&c, &range(T, T + 24 * H)).unwrap();
        assert_eq!(r.total, 3);
        assert_eq!(r.items[0].chief_complaint.as_deref(), Some("복통"));
        assert_eq!(r.by_category[0].count, 2);
        assert!(!r.truncated);

        let mut f = range(T, T + 24 * H);
        f.grades = vec![2];
        assert_eq!(search(&c, &f).unwrap().total, 2);
        f.classes = vec![2];
        assert_eq!(search(&c, &f).unwrap().total, 0);

        let mut f = range(T, T + 48 * H);
        f.category_ids = vec![s.cats[0]];
        f.action_ids = vec![s.acts[0]];
        let r = search(&c, &f).unwrap();
        assert_eq!(r.total, 2);
        assert_eq!(r.by_category.len(), 1);
    }

    #[test]
    fn keyword_matches_complaint_body_and_name_as_plain_text() {
        let mut c = db();
        let s = seed(&mut c);
        rec(
            &mut c,
            s.a,
            T,
            s.cats[0],
            "두통",
            "체온 36.8℃, 열 없음 100%",
            s.acts[0],
        );
        rec(
            &mut c,
            s.b,
            T + H,
            s.cats[0],
            "복통",
            "배가 아픔",
            s.acts[0],
        );
        let mut f = range(T, T + 24 * H);
        for (k, n) in [
            ("두통", 1),
            ("배가", 1),
            ("서준", 1),
            ("박 서준", 1),
            ("100%", 1),
            ("%", 1),
            ("_", 0),
            ("없는말", 0),
        ] {
            f.keyword = Some(k.into());
            assert_eq!(search(&c, &f).unwrap().total, n, "{k}");
        }
        f.keyword = Some("가".repeat(51));
        assert_eq!(
            search(&c, &f).unwrap_err(),
            AppError::Validation { field: "keyword" }
        );
        assert_eq!(
            search(&c, &range(T, T)).unwrap_err(),
            AppError::Validation { field: "range" }
        );
    }

    #[test]
    fn update_changes_fields_and_lists_but_not_student() {
        let mut c = db();
        let s = seed(&mut c);
        let id = rec(&mut c, s.a, T, s.cats[0], "두통", "머리가 아픔", s.acts[0]);
        let before = get(&c, id).unwrap();
        let after = update(
            &mut c,
            id,
            &RecordEdit {
                occurred_at: T + H,
                category_ids: vec![s.cats[1], s.cats[0]],
                chief_complaint: Some("  ".into()),
                body: " 고친 내용 ".into(),
                action_ids: vec![s.acts[4]],
                action_memo: None,
            },
        )
        .unwrap();
        assert_eq!(after.student.id, s.a);
        assert_eq!(after.occurred_at, T + H);
        assert_eq!(after.chief_complaint, None);
        assert_eq!(after.body, "고친 내용");
        assert_eq!(after.category_ids, vec![s.cats[0], s.cats[1]]);
        assert_eq!(after.action_ids, vec![s.acts[4]]);
        assert_eq!(after.created_at, before.created_at);
        assert!(after.updated_at >= before.updated_at);

        let bad = RecordEdit {
            occurred_at: T,
            category_ids: vec![],
            chief_complaint: None,
            body: "x".into(),
            action_ids: vec![],
            action_memo: None,
        };
        assert_eq!(
            update(&mut c, id, &bad).unwrap_err(),
            AppError::Validation {
                field: "categories"
            }
        );
        // 실패해도 이전 내용 유지
        assert_eq!(get(&c, id).unwrap().body, "고친 내용");
    }

    #[test]
    fn edit_keeps_categories_turned_off_later_but_cannot_add_them() {
        let mut c = db();
        let s = seed(&mut c);
        let id = rec(&mut c, s.a, T, s.cats[0], "두통", "머리가 아픔", s.acts[0]);
        crate::lookups::set_active(&c, LookupKind::Category, s.cats[0], false).unwrap();
        crate::lookups::set_active(&c, LookupKind::Action, s.acts[0], false).unwrap();
        let edit = |cats: Vec<i64>, acts: Vec<i64>| RecordEdit {
            occurred_at: T,
            category_ids: cats,
            chief_complaint: None,
            body: "고침".into(),
            action_ids: acts,
            action_memo: None,
        };
        // 이미 붙어 있던 꺼진 분류·조치는 그대로 둘 수 있다
        let r = update(&mut c, id, &edit(vec![s.cats[0]], vec![s.acts[0]])).unwrap();
        assert_eq!(r.category_ids, vec![s.cats[0]]);
        // 다른 기록에는 꺼진 분류를 새로 붙일 수 없다
        let other = rec(&mut c, s.b, T, s.cats[1], "복통", "배", s.acts[1]);
        assert_eq!(
            update(&mut c, other, &edit(vec![s.cats[0]], vec![])).unwrap_err(),
            AppError::Validation {
                field: "categories"
            }
        );
        assert_eq!(
            update(&mut c, other, &edit(vec![s.cats[1]], vec![s.acts[0]])).unwrap_err(),
            AppError::Validation { field: "actions" }
        );
    }

    #[test]
    fn delete_hides_restore_brings_back_and_purge_after_30_days() {
        let mut c = db();
        let s = seed(&mut c);
        let id = rec(&mut c, s.a, T, s.cats[0], "두통", "머리", s.acts[0]);
        delete(&c, id).unwrap();
        assert_eq!(delete(&c, id).unwrap_err(), AppError::NotFound);
        assert_eq!(search(&c, &range(T, T + H)).unwrap().total, 0);
        assert_eq!(trash_list(&c).unwrap().len(), 1);
        assert!(student_history(&c, s.a).unwrap().records.is_empty());
        let edit = RecordEdit {
            occurred_at: T,
            category_ids: vec![s.cats[0]],
            chief_complaint: None,
            body: "x".into(),
            action_ids: vec![],
            action_memo: None,
        };
        assert_eq!(update(&mut c, id, &edit).unwrap_err(), AppError::NotFound);

        restore(&c, id).unwrap();
        assert_eq!(search(&c, &range(T, T + H)).unwrap().total, 1);
        assert!(trash_list(&c).unwrap().is_empty());

        delete(&c, id).unwrap();
        let deleted_at = trash_list(&c).unwrap()[0].deleted_at.unwrap();
        assert_eq!(purge_trash(&c, deleted_at + TRASH_KEEP_MS - 1).unwrap(), 0);
        assert_eq!(purge_trash(&c, deleted_at + TRASH_KEEP_MS + 1).unwrap(), 1);
        assert!(trash_list(&c).unwrap().is_empty());
        let links: i64 = c
            .query_row("SELECT count(*) FROM record_category", [], |r| r.get(0))
            .unwrap();
        assert_eq!(links, 0);
    }

    #[test]
    fn history_is_newest_first_for_one_student() {
        let mut c = db();
        let s = seed(&mut c);
        rec(&mut c, s.a, T, s.cats[0], "첫째", "a", s.acts[0]);
        rec(&mut c, s.b, T + H, s.cats[0], "다른 학생", "b", s.acts[0]);
        rec(&mut c, s.a, T + 2 * H, s.cats[0], "둘째", "c", s.acts[0]);
        let h = student_history(&c, s.a).unwrap();
        assert_eq!(h.student.name, "김하늘");
        let cc: Vec<_> = h
            .records
            .iter()
            .map(|r| r.chief_complaint.clone().unwrap())
            .collect();
        assert_eq!(cc, vec!["둘째", "첫째"]);
        assert_eq!(student_history(&c, 9999).unwrap_err(), AppError::NotFound);
    }

    #[test]
    fn roster_counts_and_splits_enrolled_from_inactive() {
        let mut c = db();
        let s = seed(&mut c);
        let x = add_student(&c, &input(3, 1, 2, "이도윤")).unwrap().id;
        set_status(&c, x, Status::Transferred).unwrap();
        rec(&mut c, s.a, T, s.cats[0], "두통", "a", s.acts[0]);
        let gone = rec(&mut c, s.a, T + H, s.cats[0], "복통", "b", s.acts[0]);
        delete(&c, gone).unwrap();

        let r = roster(&c, 2026, false).unwrap();
        assert_eq!(r.len(), 2);
        assert_eq!(r[0].student.name, "박서준"); // 1학년 먼저
        assert_eq!(r[0].count, 0);
        assert_eq!(r[1].count, 1);
        assert_eq!(r[1].last_at, Some(T));
        assert_eq!(r[1].last_complaint.as_deref(), Some("두통"));
        assert_eq!(r[1].chosung, "ㄱㅎㄴ");
        let out = roster(&c, 2026, true).unwrap();
        assert_eq!(out.len(), 1);
        assert_eq!(out[0].student.status, Status::Transferred);

        let y = school_years(&c).unwrap();
        assert_eq!(
            y,
            vec![YearCount {
                school_year: 2026,
                enrolled: 2,
                inactive: 1
            }]
        );
    }
}
