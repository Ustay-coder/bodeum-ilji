//! 설정 › 상담 분류·조치 관리 (PRD FR-C03·C04, UI-09 · Tech Spec G lookup_*).
//!
//! 삭제는 없다. 끄면(active = 0) 상담 기록에 안 나오고 지난 기록에는 그대로 남는다.
//! 이름을 바꾸면 지난 기록에도 새 이름으로 보인다 (기록은 id로 이어져 있다).

use rusqlite::{Connection, OptionalExtension, TransactionBehavior, params};
use serde::Serialize;

use crate::app_error::{AppError, AppResult};
use crate::records::LookupKind;
use crate::students::clean_name;

pub const NAME_MAX: usize = 20;
/// 한 목록에 둘 수 있는 최대 항목 수
pub const ITEMS_MAX: i64 = 50;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct LookupItem {
    pub id: i64,
    pub name: String,
    pub active: bool,
    /// 이 항목을 쓴 기록 수 (휴지통 포함)
    pub used: i64,
}

fn link_table(kind: LookupKind) -> (&'static str, &'static str) {
    match kind {
        LookupKind::Category => ("record_category", "category_id"),
        LookupKind::Action => ("record_action", "action_id"),
    }
}

/// 사용 안 함까지 모두, 순서대로
pub fn all(conn: &Connection, kind: LookupKind) -> AppResult<Vec<LookupItem>> {
    let t = kind.table();
    let (lt, lc) = link_table(kind);
    let mut stmt = conn.prepare(&format!(
        "SELECT x.id, x.name, x.active, (SELECT count(*) FROM {lt} l WHERE l.{lc} = x.id)
         FROM {t} x ORDER BY x.sort_order, x.id"
    ))?;
    let rows = stmt.query_map([], |r| {
        Ok(LookupItem {
            id: r.get(0)?,
            name: r.get(1)?,
            active: r.get::<_, i64>(2)? == 1,
            used: r.get(3)?,
        })
    })?;
    Ok(rows.collect::<Result<_, _>>()?)
}

fn one(conn: &Connection, kind: LookupKind, id: i64) -> AppResult<LookupItem> {
    all(conn, kind)?
        .into_iter()
        .find(|x| x.id == id)
        .ok_or(AppError::NotFound)
}

fn checked_name(name: &str) -> AppResult<String> {
    let n = clean_name(name);
    if !(1..=NAME_MAX).contains(&n.chars().count()) {
        return Err(AppError::Validation { field: "name" });
    }
    Ok(n)
}

/// 같은 이름(공백 무시)이 다른 항목에 있으면 그 id
fn taken(conn: &Connection, kind: LookupKind, name: &str, except: i64) -> AppResult<Option<i64>> {
    let key = name.replace(' ', "");
    Ok(conn
        .query_row(
            &format!(
                "SELECT id FROM {} WHERE replace(name, ' ', '') = ?1 AND id <> ?2",
                kind.table()
            ),
            params![key, except],
            |r| r.get(0),
        )
        .optional()?)
}

pub fn add(conn: &Connection, kind: LookupKind, name: &str) -> AppResult<LookupItem> {
    let name = checked_name(name)?;
    if taken(conn, kind, &name, 0)?.is_some() {
        return Err(AppError::DuplicateName);
    }
    let t = kind.table();
    let n: i64 = conn.query_row(&format!("SELECT count(*) FROM {t}"), [], |r| r.get(0))?;
    if n >= ITEMS_MAX {
        return Err(AppError::Validation { field: "too_many" });
    }
    conn.execute(
        &format!(
            "INSERT INTO {t} (name, sort_order, active)
             VALUES (?1, (SELECT coalesce(max(sort_order), 0) + 1 FROM {t}), 1)"
        ),
        [&name],
    )?;
    one(conn, kind, conn.last_insert_rowid())
}

pub fn rename(conn: &Connection, kind: LookupKind, id: i64, name: &str) -> AppResult<LookupItem> {
    let name = checked_name(name)?;
    if taken(conn, kind, &name, id)?.is_some() {
        return Err(AppError::DuplicateName);
    }
    let n = conn.execute(
        &format!("UPDATE {} SET name = ?1 WHERE id = ?2", kind.table()),
        params![name, id],
    )?;
    if n == 0 {
        return Err(AppError::NotFound);
    }
    one(conn, kind, id)
}

/// 켜기·끄기. 상담 분류는 하나 이상 골라야 저장되므로 마지막 하나는 끌 수 없다.
pub fn set_active(
    conn: &Connection,
    kind: LookupKind,
    id: i64,
    active: bool,
) -> AppResult<LookupItem> {
    let t = kind.table();
    if !active && kind == LookupKind::Category {
        let others: i64 = conn.query_row(
            &format!("SELECT count(*) FROM {t} WHERE active = 1 AND id <> ?1"),
            [id],
            |r| r.get(0),
        )?;
        if others == 0 {
            return Err(AppError::Validation {
                field: "last_active",
            });
        }
    }
    let n = conn.execute(
        &format!("UPDATE {t} SET active = ?1 WHERE id = ?2"),
        params![active as i64, id],
    )?;
    if n == 0 {
        return Err(AppError::NotFound);
    }
    one(conn, kind, id)
}

/// 끌어서 바꾼 순서. ids는 그 목록의 모든 항목이 한 번씩 있어야 한다.
pub fn reorder(conn: &mut Connection, kind: LookupKind, ids: &[i64]) -> AppResult<Vec<LookupItem>> {
    let t = kind.table();
    let mut have: Vec<i64> = all(conn, kind)?.into_iter().map(|x| x.id).collect();
    let mut want = ids.to_vec();
    have.sort_unstable();
    want.sort_unstable();
    if have != want {
        return Err(AppError::Validation { field: "order" });
    }
    let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
    {
        let mut stmt = tx.prepare(&format!("UPDATE {t} SET sort_order = ?1 WHERE id = ?2"))?;
        for (i, id) in ids.iter().enumerate() {
            stmt.execute(params![(i + 1) as i64, id])?;
        }
    }
    tx.commit()?;
    all(conn, kind)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::records::lookup_active;
    use crate::students::tests::db;

    const C: LookupKind = LookupKind::Category;
    const A: LookupKind = LookupKind::Action;

    #[test]
    fn add_rename_and_duplicates() {
        let c = db();
        let n0 = all(&c, C).unwrap().len();
        let x = add(&c, C, "  구강  건강 ").unwrap();
        assert_eq!(x.name, "구강 건강");
        assert!(x.active);
        let list = all(&c, C).unwrap();
        assert_eq!(list.len(), n0 + 1);
        assert_eq!(list.last().unwrap().id, x.id);
        // 공백만 다른 같은 이름은 안 됨
        assert_eq!(add(&c, C, "구강건강").unwrap_err(), AppError::DuplicateName);
        assert_eq!(
            rename(&c, C, x.id, "기타").unwrap_err(),
            AppError::DuplicateName
        );
        // 자기 이름으로 바꾸기는 됨
        assert_eq!(rename(&c, C, x.id, "구강 건강").unwrap().name, "구강 건강");
        assert_eq!(rename(&c, C, x.id, "치아").unwrap().name, "치아");
        assert_eq!(
            add(&c, C, "  ").unwrap_err(),
            AppError::Validation { field: "name" }
        );
        assert_eq!(
            add(&c, C, &"가".repeat(21)).unwrap_err(),
            AppError::Validation { field: "name" }
        );
        assert_eq!(rename(&c, C, 9999, "새것").unwrap_err(), AppError::NotFound);
        // 분류와 조치는 이름이 겹쳐도 된다
        add(&c, A, "치아").unwrap();
    }

    #[test]
    fn off_items_leave_record_screen_but_stay_listed() {
        let c = db();
        let first = all(&c, C).unwrap()[0].clone();
        let off = set_active(&c, C, first.id, false).unwrap();
        assert!(!off.active);
        assert!(
            !lookup_active(&c, C)
                .unwrap()
                .iter()
                .any(|x| x.id == first.id)
        );
        // 제자리에 남는다
        assert_eq!(all(&c, C).unwrap()[0].id, first.id);
        set_active(&c, C, first.id, true).unwrap();
        assert!(
            lookup_active(&c, C)
                .unwrap()
                .iter()
                .any(|x| x.id == first.id)
        );
    }

    #[test]
    fn last_category_cannot_be_turned_off_but_actions_can() {
        let c = db();
        let cats = all(&c, C).unwrap();
        for x in &cats[1..] {
            set_active(&c, C, x.id, false).unwrap();
        }
        assert_eq!(
            set_active(&c, C, cats[0].id, false).unwrap_err(),
            AppError::Validation {
                field: "last_active"
            }
        );
        for x in all(&c, A).unwrap() {
            set_active(&c, A, x.id, false).unwrap();
        }
        assert!(lookup_active(&c, A).unwrap().is_empty());
    }

    #[test]
    fn reorder_needs_every_item_once() {
        let mut c = db();
        let mut ids: Vec<i64> = all(&c, C).unwrap().iter().map(|x| x.id).collect();
        ids.reverse();
        let out = reorder(&mut c, C, &ids).unwrap();
        assert_eq!(out.iter().map(|x| x.id).collect::<Vec<_>>(), ids);
        assert_eq!(lookup_active(&c, C).unwrap()[0].id, ids[0]);
        let short = &ids[1..];
        assert_eq!(
            reorder(&mut c, C, short).unwrap_err(),
            AppError::Validation { field: "order" }
        );
        let mut dup = ids.clone();
        dup[0] = dup[1];
        assert_eq!(
            reorder(&mut c, C, &dup).unwrap_err(),
            AppError::Validation { field: "order" }
        );
    }
}
