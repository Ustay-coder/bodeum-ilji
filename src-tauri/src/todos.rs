//! 할 일 (PRD v0.1.9 FR-L, UI-15).
//!
//! 날짜마다 할 일을 적고 체크한다. 오늘이 며칠인지는 화면(PC 시간대)이 정해 넘긴다.
//! 안 한 채 날짜가 지나도 날짜를 바꾸지 않는다. 화면이 "지난 할 일"로 따로 보여 준다.

use rusqlite::{Connection, OptionalExtension};
use serde::{Deserialize, Serialize};

use crate::app_error::{AppError, AppResult};
use crate::medicines::parse_date;
use crate::students::{clean_name, now_ms};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Todo {
    pub id: i64,
    /// "YYYY-MM-DD"
    pub due_on: String,
    pub title: String,
    pub memo: String,
    /// 체크한 시각. 안 했으면 None
    pub done_at: Option<i64>,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
pub struct TodoInput {
    pub due_on: String,
    pub title: String,
    #[serde(default)]
    pub memo: String,
}

/// 화면이 한 번에 읽는 범위. 날짜는 모두 "YYYY-MM-DD"이고 양 끝을 포함한다
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
pub struct TodoRange {
    /// 달력에 보이는 달
    pub from: String,
    pub to: String,
    pub today: String,
    /// 다가오는 할 일의 마지막 날
    pub soon: String,
    /// 지난 할 일 가운데 이 시각(오늘 0시) 뒤에 체크한 것은 함께 준다. 체크하자마자 사라지지 않게
    pub done_since: i64,
}

fn clean(input: &TodoInput) -> AppResult<TodoInput> {
    let due_on = parse_date(&input.due_on).ok_or(AppError::Validation { field: "due_on" })?;
    let title = clean_name(&input.title);
    if !(1..=100).contains(&title.chars().count()) {
        return Err(AppError::Validation { field: "title" });
    }
    let memo = input.memo.trim().to_string();
    if memo.chars().count() > 500 {
        return Err(AppError::Validation { field: "memo" });
    }
    Ok(TodoInput {
        due_on,
        title,
        memo,
    })
}

const COLS: &str = "id, due_on, title, memo, done_at, created_at, updated_at";

fn row(r: &rusqlite::Row<'_>) -> rusqlite::Result<Todo> {
    Ok(Todo {
        id: r.get(0)?,
        due_on: r.get(1)?,
        title: r.get(2)?,
        memo: r.get(3)?,
        done_at: r.get(4)?,
        created_at: r.get(5)?,
        updated_at: r.get(6)?,
    })
}

/// 보이는 달, 오늘부터 soon까지, 그리고 지난 할 일. 날짜순, 같은 날은 적은 순서
pub fn list(conn: &Connection, range: &TodoRange) -> AppResult<Vec<Todo>> {
    let mut stmt = conn.prepare(&format!(
        "SELECT {COLS} FROM todo
         WHERE due_on BETWEEN ?1 AND ?2
            OR due_on BETWEEN ?3 AND ?4
            OR (due_on < ?3 AND (done_at IS NULL OR done_at >= ?5))
         ORDER BY due_on, created_at, id"
    ))?;
    let rows = stmt.query_map(
        (
            &range.from,
            &range.to,
            &range.today,
            &range.soon,
            range.done_since,
        ),
        row,
    )?;
    Ok(rows.collect::<Result<_, _>>()?)
}

fn get(conn: &Connection, id: i64) -> AppResult<Todo> {
    conn.query_row(&format!("SELECT {COLS} FROM todo WHERE id = ?1"), [id], row)
        .optional()?
        .ok_or(AppError::NotFound)
}

fn insert(
    conn: &Connection,
    input: &TodoInput,
    done_at: Option<i64>,
    created_at: i64,
) -> AppResult<Todo> {
    let t = clean(input)?;
    conn.execute(
        "INSERT INTO todo (due_on, title, memo, done_at, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
        (&t.due_on, &t.title, &t.memo, done_at, created_at, now_ms()),
    )?;
    get(conn, conn.last_insert_rowid())
}

pub fn create(conn: &Connection, input: &TodoInput) -> AppResult<Todo> {
    insert(conn, input, None, now_ms())
}

pub fn update(conn: &Connection, id: i64, input: &TodoInput) -> AppResult<Todo> {
    let t = clean(input)?;
    conn.execute(
        "UPDATE todo SET due_on = ?1, title = ?2, memo = ?3, updated_at = ?4 WHERE id = ?5",
        (&t.due_on, &t.title, &t.memo, now_ms(), id),
    )?;
    get(conn, id)
}

/// 체크하거나 푼다. 이미 체크한 것을 또 체크해도 처음 시각을 지킨다
pub fn set_done(conn: &Connection, id: i64, done: bool) -> AppResult<Todo> {
    let now = now_ms();
    conn.execute(
        "UPDATE todo SET done_at = CASE WHEN ?1 THEN coalesce(done_at, ?2) END, updated_at = ?2 WHERE id = ?3",
        (done, now, id),
    )?;
    get(conn, id)
}

/// 지우기. 되돌리기는 화면이 갖고 있던 내용을 restore로 다시 넣는다
pub fn delete(conn: &Connection, id: i64) -> AppResult<()> {
    if conn.execute("DELETE FROM todo WHERE id = ?1", [id])? == 0 {
        return Err(AppError::NotFound);
    }
    Ok(())
}

/// 지운 할 일을 체크와 적은 시각까지 되살린다. 지운 id는 그사이 새 할 일이 가져갔을 수 있어 새로 받는다
pub fn restore(conn: &Connection, todo: &Todo) -> AppResult<Todo> {
    let input = TodoInput {
        due_on: todo.due_on.clone(),
        title: todo.title.clone(),
        memo: todo.memo.clone(),
    };
    insert(conn, &input, todo.done_at, todo.created_at)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::students::tests::db;

    fn inp(due_on: &str, title: &str) -> TodoInput {
        TodoInput {
            due_on: due_on.into(),
            title: title.into(),
            memo: String::new(),
        }
    }

    /// 2027-03-10에 4월 달력을 보는 화면
    fn april() -> TodoRange {
        TodoRange {
            from: "2027-04-01".into(),
            to: "2027-04-30".into(),
            today: "2027-03-10".into(),
            soon: "2027-03-17".into(),
            done_since: 1_000,
        }
    }

    fn titles(c: &Connection) -> Vec<String> {
        list(c, &april())
            .unwrap()
            .into_iter()
            .map(|t| t.title)
            .collect()
    }

    #[test]
    fn lists_the_month_this_week_and_unfinished_past() {
        let c = db();
        for (day, title) in [
            ("2027-04-30", "달 끝"),
            ("2027-03-18", "아직 멀다"),
            ("2027-03-17", "이레 뒤"),
            ("2027-03-10", "오늘"),
            ("2027-03-08", "지난 일"),
        ] {
            create(&c, &inp(day, title)).unwrap();
        }
        let old = create(&c, &inp("2027-03-01", "예전에 한 일")).unwrap();
        c.execute("UPDATE todo SET done_at = 999 WHERE id = ?1", [old.id])
            .unwrap();
        assert_eq!(titles(&c), ["지난 일", "오늘", "이레 뒤", "달 끝"]);
        // 지난 일을 오늘 체크하면 오늘은 그 자리에 남는다
        c.execute("UPDATE todo SET done_at = 1000 WHERE id = ?1", [old.id])
            .unwrap();
        assert_eq!(titles(&c)[0], "예전에 한 일");
    }

    #[test]
    fn check_edit_delete_and_bring_back() {
        let c = db();
        let a = create(&c, &inp("2027-03-10", "  구급함   점검 ")).unwrap();
        assert_eq!((a.title.as_str(), a.done_at), ("구급함 점검", None));
        let done = set_done(&c, a.id, true).unwrap();
        assert!(done.done_at.is_some());
        assert_eq!(set_done(&c, a.id, true).unwrap().done_at, done.done_at);

        let mut e = inp("2027-03-12", "구급함 점검");
        e.memo = " 밴드 채우기 ".into();
        let moved = update(&c, a.id, &e).unwrap();
        assert_eq!(
            (moved.due_on.as_str(), moved.memo.as_str(), moved.done_at),
            ("2027-03-12", "밴드 채우기", done.done_at)
        );

        delete(&c, a.id).unwrap();
        // 지운 id를 새 할 일이 가져가도 되돌릴 수 있다
        let b = create(&c, &inp("2027-03-10", "다른 일")).unwrap();
        let back = restore(&c, &moved).unwrap();
        assert_ne!(back.id, b.id);
        assert_eq!(
            (back.title, back.memo, back.done_at, back.created_at),
            (moved.title, moved.memo, moved.done_at, moved.created_at)
        );
        assert_eq!(set_done(&c, back.id, false).unwrap().done_at, None);
    }

    #[test]
    fn bad_input_and_missing_rows_are_refused() {
        let c = db();
        let field = |i: &TodoInput| match create(&c, i).unwrap_err() {
            AppError::Validation { field } => field,
            e => panic!("{e:?}"),
        };
        assert_eq!(field(&inp("2027-02-30", "없는 날")), "due_on");
        assert_eq!(field(&inp("2027-03-10", "  ")), "title");
        assert_eq!(field(&inp("2027-03-10", &"가".repeat(101))), "title");
        let mut long = inp("2027-03-10", "가");
        long.memo = "가".repeat(501);
        assert_eq!(field(&long), "memo");
        assert_eq!(
            update(&c, 9, &inp("2027-03-10", "가")).unwrap_err(),
            AppError::NotFound
        );
        assert_eq!(set_done(&c, 9, true).unwrap_err(), AppError::NotFound);
        assert_eq!(delete(&c, 9).unwrap_err(), AppError::NotFound);
    }
}
