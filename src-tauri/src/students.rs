//! 학생 명부와 앱 설정 (PRD FR-A01, FR-B01, B02, B04, B06 · Tech Spec T13).

use rusqlite::{Connection, OptionalExtension, Transaction};
use serde::{Deserialize, Serialize};

use crate::app_error::{AppError, AppResult};
use crate::chosung::chosung;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum Sex {
    F,
    M,
}

impl Sex {
    fn as_str(self) -> &'static str {
        match self {
            Sex::F => "F",
            Sex::M => "M",
        }
    }
    fn from_db(s: &str) -> Sex {
        if s == "M" { Sex::M } else { Sex::F }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Status {
    Enrolled,
    Transferred,
    Graduated,
}

impl Status {
    fn as_str(self) -> &'static str {
        match self {
            Status::Enrolled => "enrolled",
            Status::Transferred => "transferred",
            Status::Graduated => "graduated",
        }
    }
    fn from_db(s: &str) -> Status {
        match s {
            "transferred" => Status::Transferred,
            "graduated" => Status::Graduated,
            _ => Status::Enrolled,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct StudentInput {
    pub school_year: i64,
    pub grade: i64,
    pub class_no: i64,
    pub number: i64,
    pub name: String,
    pub sex: Sex,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Student {
    pub id: i64,
    pub school_year: i64,
    pub grade: i64,
    pub class_no: i64,
    pub number: i64,
    pub name: String,
    pub sex: Sex,
    pub status: Status,
}

pub fn now_ms() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

/// 이름 앞뒤 공백과 안쪽 연속 공백을 정리한다.
pub fn clean_name(name: &str) -> String {
    name.split_whitespace().collect::<Vec<_>>().join(" ")
}

pub fn validate(input: &StudentInput) -> AppResult<StudentInput> {
    let name = clean_name(&input.name);
    let checks: [(&'static str, bool); 5] = [
        ("school_year", (2000..=2100).contains(&input.school_year)),
        ("grade", (1..=6).contains(&input.grade)),
        ("class_no", (1..=30).contains(&input.class_no)),
        ("number", (1..=99).contains(&input.number)),
        ("name", (1..=30).contains(&name.chars().count())),
    ];
    if let Some((field, _)) = checks.iter().find(|(_, ok)| !ok) {
        return Err(AppError::Validation { field });
    }
    Ok(StudentInput {
        name,
        ..input.clone()
    })
}

pub(crate) fn row_to_student(r: &rusqlite::Row<'_>) -> rusqlite::Result<Student> {
    row_to_student_at(r, 0)
}

/// COLUMNS 순서의 학생 열이 at번째 열부터 있을 때
pub(crate) fn row_to_student_at(r: &rusqlite::Row<'_>, at: usize) -> rusqlite::Result<Student> {
    Ok(Student {
        id: r.get(at)?,
        school_year: r.get(at + 1)?,
        grade: r.get(at + 2)?,
        class_no: r.get(at + 3)?,
        number: r.get(at + 4)?,
        name: r.get(at + 5)?,
        sex: Sex::from_db(&r.get::<_, String>(at + 6)?),
        status: Status::from_db(&r.get::<_, String>(at + 7)?),
    })
}

pub(crate) const COLUMNS: &str = "id, school_year, grade, class_no, number, name, sex, status";

pub fn get(conn: &Connection, id: i64) -> AppResult<Student> {
    conn.query_row(
        &format!("SELECT {COLUMNS} FROM student WHERE id = ?1"),
        [id],
        row_to_student,
    )
    .optional()?
    .ok_or(AppError::NotFound)
}

fn find_seat(conn: &Connection, s: &StudentInput) -> AppResult<Option<i64>> {
    Ok(conn
        .query_row(
            "SELECT id FROM student WHERE school_year = ?1 AND grade = ?2 AND class_no = ?3 AND number = ?4",
            (s.school_year, s.grade, s.class_no, s.number),
            |r| r.get(0),
        )
        .optional()?)
}

/// 한 명 추가 (UI-04 ① 바로 추가, 명부 한 명씩 추가). 같은 자리 학생이 있으면 DUPLICATE_STUDENT.
pub fn create(conn: &Connection, input: &StudentInput) -> AppResult<Student> {
    let s = validate(input)?;
    if let Some(id) = find_seat(conn, &s)? {
        return Err(AppError::DuplicateStudent { student_id: id });
    }
    let now = now_ms();
    conn.execute(
        "INSERT INTO student (school_year, grade, class_no, number, name, name_chosung, sex, status, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 'enrolled', ?8, ?8)",
        (s.school_year, s.grade, s.class_no, s.number, &s.name, chosung(&s.name), s.sex.as_str(), now),
    )?;
    get(conn, conn.last_insert_rowid())
}

/// 가져오기용: 같은 자리 학생이 있으면 이름·성별만 갱신하고 재학으로 되돌린다 (T13, FR-B06).
/// 돌려주는 값은 새로 만들었으면 true.
pub fn upsert(tx: &Transaction<'_>, s: &StudentInput, now: i64) -> AppResult<bool> {
    match find_seat(tx, s)? {
        Some(id) => {
            tx.execute(
                "UPDATE student SET name = ?1, name_chosung = ?2, sex = ?3, status = 'enrolled', updated_at = ?4 WHERE id = ?5",
                (&s.name, chosung(&s.name), s.sex.as_str(), now, id),
            )?;
            Ok(false)
        }
        None => {
            tx.execute(
                "INSERT INTO student (school_year, grade, class_no, number, name, name_chosung, sex, status, created_at, updated_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 'enrolled', ?8, ?8)",
                (s.school_year, s.grade, s.class_no, s.number, &s.name, chosung(&s.name), s.sex.as_str(), now),
            )?;
            Ok(true)
        }
    }
}

/// 명부 목록 (학년·반·번호 순). include_inactive가 false면 재학생만.
pub fn list(
    conn: &Connection,
    school_year: i64,
    include_inactive: bool,
) -> AppResult<Vec<Student>> {
    let mut stmt = conn.prepare(&format!(
        "SELECT {COLUMNS} FROM student WHERE school_year = ?1 AND (?2 OR status = 'enrolled')
         ORDER BY grade, class_no, number"
    ))?;
    let rows = stmt.query_map((school_year, include_inactive), row_to_student)?;
    Ok(rows.collect::<Result<_, _>>()?)
}

pub fn update(conn: &Connection, id: i64, input: &StudentInput) -> AppResult<Student> {
    let s = validate(input)?;
    get(conn, id)?;
    if let Some(other) = find_seat(conn, &s)? {
        if other != id {
            return Err(AppError::DuplicateStudent { student_id: other });
        }
    }
    conn.execute(
        "UPDATE student SET school_year = ?1, grade = ?2, class_no = ?3, number = ?4, name = ?5,
         name_chosung = ?6, sex = ?7, updated_at = ?8 WHERE id = ?9",
        (
            s.school_year,
            s.grade,
            s.class_no,
            s.number,
            &s.name,
            chosung(&s.name),
            s.sex.as_str(),
            now_ms(),
            id,
        ),
    )?;
    get(conn, id)
}

/// 전출·졸업 처리. 학생을 지우지 않아 상담 기록이 남는다 (FR-B04).
pub fn set_status(conn: &Connection, id: i64, status: Status) -> AppResult<Student> {
    let n = conn.execute(
        "UPDATE student SET status = ?1, updated_at = ?2 WHERE id = ?3",
        (status.as_str(), now_ms(), id),
    )?;
    if n == 0 {
        return Err(AppError::NotFound);
    }
    get(conn, id)
}

// ---- 앱 설정 (학교명, 첫 실행 안내를 마쳤는지) ----

/// 첫 실행 안내(명부 가져오기 또는 명부 없이 시작)를 마쳤는지
pub fn onboarded(conn: &Connection) -> AppResult<bool> {
    Ok(conn
        .query_row(
            "SELECT value FROM app_setting WHERE key = 'onboarded'",
            [],
            |r| r.get::<_, String>(0),
        )
        .optional()?
        .is_some_and(|v| v == "1"))
}

pub fn set_onboarded(conn: &Connection) -> AppResult<()> {
    conn.execute(
        "INSERT INTO app_setting (key, value) VALUES ('onboarded', '1')
         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        [],
    )?;
    Ok(())
}

pub fn school_name(conn: &Connection) -> AppResult<Option<String>> {
    Ok(conn
        .query_row(
            "SELECT value FROM app_setting WHERE key = 'school_name'",
            [],
            |r| r.get(0),
        )
        .optional()?)
}

/// 설정에서 학교 이름 바꾸기. 비우면 지운다 (인쇄 머리에 학교 이름이 빠짐).
pub fn change_school_name(conn: &Connection, name: &str) -> AppResult<Option<String>> {
    if clean_name(name).is_empty() {
        conn.execute("DELETE FROM app_setting WHERE key = 'school_name'", [])?;
        // 학교 이름으로 첫 실행 여부를 보던 예전 설치도 다시 안내로 가지 않게
        set_onboarded(conn)?;
        return Ok(None);
    }
    set_school_name(conn, name)?;
    school_name(conn)
}

pub fn set_school_name(conn: &Connection, name: &str) -> AppResult<()> {
    let name = clean_name(name);
    if !(1..=50).contains(&name.chars().count()) {
        return Err(AppError::Validation {
            field: "school_name",
        });
    }
    conn.execute(
        "INSERT INTO app_setting (key, value) VALUES ('school_name', ?1)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        [name],
    )?;
    Ok(())
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use crate::schema::migrate;

    pub fn db() -> Connection {
        let mut c = Connection::open_in_memory().unwrap();
        c.execute_batch("PRAGMA foreign_keys = ON;").unwrap();
        migrate(&mut c).unwrap();
        c
    }

    pub fn input(grade: i64, class_no: i64, number: i64, name: &str) -> StudentInput {
        StudentInput {
            school_year: 2026,
            grade,
            class_no,
            number,
            name: name.into(),
            sex: Sex::F,
        }
    }

    #[test]
    fn creates_student_with_chosung() {
        let c = db();
        let s = create(&c, &input(2, 3, 15, "  김하늘 ")).unwrap();
        assert_eq!(s.name, "김하늘");
        let ch: String = c
            .query_row("SELECT name_chosung FROM student", [], |r| r.get(0))
            .unwrap();
        assert_eq!(ch, "ㄱㅎㄴ");
    }

    #[test]
    fn same_seat_is_reported_with_existing_id() {
        let c = db();
        let first = create(&c, &input(2, 3, 15, "가상학생")).unwrap();
        assert_eq!(
            create(&c, &input(2, 3, 15, "다른이름")).unwrap_err(),
            AppError::DuplicateStudent {
                student_id: first.id
            }
        );
    }

    #[test]
    fn rejects_out_of_range_fields() {
        let c = db();
        assert_eq!(
            create(&c, &input(0, 1, 1, "가")).unwrap_err(),
            AppError::Validation { field: "grade" }
        );
        assert_eq!(
            create(&c, &input(1, 1, 1, "   ")).unwrap_err(),
            AppError::Validation { field: "name" }
        );
    }

    #[test]
    fn transferred_student_leaves_default_list_but_stays() {
        let c = db();
        let s = create(&c, &input(1, 1, 1, "가상학생")).unwrap();
        set_status(&c, s.id, Status::Transferred).unwrap();
        assert!(list(&c, 2026, false).unwrap().is_empty());
        assert_eq!(list(&c, 2026, true).unwrap().len(), 1);
    }

    #[test]
    fn update_refuses_to_take_another_seat() {
        let c = db();
        let a = create(&c, &input(1, 1, 1, "가")).unwrap();
        let b = create(&c, &input(1, 1, 2, "나")).unwrap();
        assert_eq!(
            update(&c, b.id, &input(1, 1, 1, "나")).unwrap_err(),
            AppError::DuplicateStudent { student_id: a.id }
        );
        assert_eq!(
            update(&c, b.id, &input(1, 1, 3, "나나")).unwrap().name,
            "나나"
        );
    }

    #[test]
    fn onboarded_flag_round_trip() {
        let c = db();
        assert!(!onboarded(&c).unwrap());
        set_onboarded(&c).unwrap();
        set_onboarded(&c).unwrap();
        assert!(onboarded(&c).unwrap());
    }

    #[test]
    fn school_name_round_trip() {
        let c = db();
        assert_eq!(school_name(&c).unwrap(), None);
        set_school_name(&c, " 한빛중학교 ").unwrap();
        set_school_name(&c, "한빛중학교").unwrap();
        assert_eq!(school_name(&c).unwrap().as_deref(), Some("한빛중학교"));
        assert!(set_school_name(&c, "  ").is_err());
    }
}
