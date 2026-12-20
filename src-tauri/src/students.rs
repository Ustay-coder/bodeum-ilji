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
    fn from_db(s: Option<String>) -> Option<Sex> {
        match s.as_deref() {
            Some("M") => Some(Sex::M),
            Some("F") => Some(Sex::F),
            _ => None,
        }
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
    /// 학년·반·번호·성별은 비워도 된다 (12-19 김지안: 이름만으로 등록)
    #[serde(default)]
    pub grade: Option<i64>,
    #[serde(default)]
    pub class_no: Option<i64>,
    #[serde(default)]
    pub number: Option<i64>,
    pub name: String,
    #[serde(default)]
    pub sex: Option<Sex>,
}

impl StudentInput {
    /// 학년·반·번호가 모두 있으면 그 자리
    pub(crate) fn seat(&self) -> Option<(i64, i64, i64)> {
        Some((self.grade?, self.class_no?, self.number?))
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Student {
    pub id: i64,
    pub school_year: i64,
    pub grade: Option<i64>,
    pub class_no: Option<i64>,
    pub number: Option<i64>,
    pub name: String,
    pub sex: Option<Sex>,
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
        ("grade", input.grade.is_none_or(|g| (1..=6).contains(&g))),
        (
            "class_no",
            input.class_no.is_none_or(|c| (1..=30).contains(&c)),
        ),
        ("number", input.number.is_none_or(|n| (1..=99).contains(&n))),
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
        sex: Sex::from_db(r.get(at + 6)?),
        status: Status::from_db(&r.get::<_, String>(at + 7)?),
    })
}

pub(crate) const COLUMNS: &str = "id, school_year, grade, class_no, number, name, sex, status";

/// 학년·반·번호 순, 번호가 빈 학생은 뒤에 이름순 (PRD v0.4). p는 "s." 같은 표 이름 앞붙이
pub(crate) fn seat_order(p: &str) -> String {
    format!(
        "{p}grade IS NULL, {p}grade, {p}class_no IS NULL, {p}class_no, {p}number IS NULL, {p}number, {p}name, {p}id"
    )
}

fn sex_db(s: Option<Sex>) -> Option<&'static str> {
    s.map(Sex::as_str)
}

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
    let Some((g, c, n)) = s.seat() else {
        return Ok(None);
    };
    Ok(conn
        .query_row(
            "SELECT id FROM student WHERE school_year = ?1 AND grade = ?2 AND class_no = ?3 AND number = ?4",
            (s.school_year, g, c, n),
            |r| r.get(0),
        )
        .optional()?)
}

/// 번호가 다 갖춰지지 않은 학생: 같은 학년도에 이름과 학년·반·번호(빈 칸 포함)가 똑같은 학생이
/// 딱 한 명이면 그 학생
fn find_same(conn: &Connection, s: &StudentInput) -> AppResult<Option<i64>> {
    let ids = ids(
        conn,
        "SELECT id FROM student WHERE school_year = ?1 AND name = ?2
           AND grade IS ?3 AND class_no IS ?4 AND number IS ?5 LIMIT 2",
        (s.school_year, &s.name, s.grade, s.class_no, s.number),
    )?;
    Ok(if ids.len() == 1 { Some(ids[0]) } else { None })
}

/// 이름만 있는 학생(학년·반·번호 모두 빈 칸) 가운데 같은 이름이 딱 한 명이면 그 학생.
/// 나중에 번호가 있는 명부를 가져오면 이 학생에게 번호를 채운다.
fn find_nameonly(conn: &Connection, s: &StudentInput) -> AppResult<Option<i64>> {
    let ids = ids(
        conn,
        "SELECT id FROM student WHERE school_year = ?1 AND name = ?2
           AND grade IS NULL AND class_no IS NULL AND number IS NULL LIMIT 2",
        (s.school_year, &s.name),
    )?;
    Ok(if ids.len() == 1 { Some(ids[0]) } else { None })
}

fn ids(conn: &Connection, sql: &str, p: impl rusqlite::Params) -> AppResult<Vec<i64>> {
    let mut stmt = conn.prepare(sql)?;
    let rows = stmt.query_map(p, |r| r.get(0))?;
    Ok(rows.collect::<Result<_, _>>()?)
}

/// 같은 학생으로 볼 기존 학생: 번호가 다 있으면 같은 자리.
/// 번호가 덜 갖춰졌으면 이름과 빈 칸까지 똑같은 학생 (PRD v0.4: 동명이인은 학년·반·번호로 구분).
pub(crate) fn find_existing(conn: &Connection, s: &StudentInput) -> AppResult<Option<i64>> {
    if s.seat().is_some() {
        return find_seat(conn, s);
    }
    find_same(conn, s)
}

/// 한 명 추가 (UI-04 ① 바로 추가, 명부 한 명씩 추가). 같은 자리 학생이 있으면 DUPLICATE_STUDENT.
pub fn create(conn: &Connection, input: &StudentInput) -> AppResult<Student> {
    let s = validate(input)?;
    if let Some(id) = find_existing(conn, &s)? {
        return Err(AppError::DuplicateStudent { student_id: id });
    }
    insert(conn, &s, now_ms())?;
    get(conn, conn.last_insert_rowid())
}

fn insert(conn: &Connection, s: &StudentInput, now: i64) -> AppResult<()> {
    conn.execute(
        "INSERT INTO student (school_year, grade, class_no, number, name, name_chosung, sex, status, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 'enrolled', ?8, ?8)",
        (s.school_year, s.grade, s.class_no, s.number, &s.name, chosung(&s.name), sex_db(s.sex), now),
    )?;
    Ok(())
}

/// 가져오기용 (T13, FR-B06). 돌려주는 값은 새로 만들었으면 true.
/// - 번호가 다 있는 행: 같은 자리 학생이면 이름·성별을 갱신, 없고 이름만 있는 같은 이름 학생이
///   한 명이면 그 학생에게 번호를 채운다.
/// - 번호가 비어 있는 행: 이름과 빈 칸까지 같은 학생이 한 명이면 그 학생.
///
/// 맞춘 학생은 재학으로 되돌린다. 성별이 비어 있으면 원래 성별을 둔다.
/// 돌려주는 값: (학생 id, 새로 만들었는지)
pub fn upsert(tx: &Transaction<'_>, s: &StudentInput, now: i64) -> AppResult<(i64, bool)> {
    let found = match find_existing(tx, s)? {
        Some(id) => Some(id),
        None if s.seat().is_some() => find_nameonly(tx, s)?,
        None => None,
    };
    match found {
        Some(id) => {
            // 비어 있는 값으로 기존 값을 지우지 않는다
            tx.execute(
                "UPDATE student SET grade = COALESCE(?1, grade), class_no = COALESCE(?2, class_no),
                   number = COALESCE(?3, number), name = ?4, name_chosung = ?5,
                   sex = COALESCE(?6, sex), status = 'enrolled', updated_at = ?7 WHERE id = ?8",
                (
                    s.grade,
                    s.class_no,
                    s.number,
                    &s.name,
                    chosung(&s.name),
                    sex_db(s.sex),
                    now,
                    id,
                ),
            )?;
            Ok((id, false))
        }
        None => {
            insert(tx, s, now)?;
            Ok((tx.last_insert_rowid(), true))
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
         ORDER BY {}",
        seat_order("")
    ))?;
    let rows = stmt.query_map((school_year, include_inactive), row_to_student)?;
    Ok(rows.collect::<Result<_, _>>()?)
}

pub fn update(conn: &Connection, id: i64, input: &StudentInput) -> AppResult<Student> {
    let s = validate(input)?;
    get(conn, id)?;
    if let Some(other) = find_existing(conn, &s)? {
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
            sex_db(s.sex),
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

// ---- 새 학년도 잇기 (FR-B07), 반에서 고르기 (FR-B03) ----

/// 올해 학생을 작년 학생과 잇는다. None이면 끊는다.
pub fn set_prev(conn: &Connection, id: i64, prev_id: Option<i64>) -> AppResult<()> {
    conn.execute(
        "UPDATE student SET prev_id = ?1 WHERE id = ?2",
        (prev_id, id),
    )?;
    Ok(())
}

/// 지난 학년도 학생 바꾸기 후보 하나: 작년 같은 이름 학생과, 그 학생이 지금 이어진 올해 학생
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct LinkOption {
    pub student: Student,
    pub linked_to: Option<Student>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct LinkOptions {
    pub current: Option<Student>,
    pub options: Vec<LinkOption>,
}

fn prev_of(conn: &Connection, id: i64) -> AppResult<Option<i64>> {
    Ok(conn
        .query_row("SELECT prev_id FROM student WHERE id = ?1", [id], |r| {
            r.get(0)
        })
        .optional()?
        .flatten())
}

fn linked_from(conn: &Connection, prev_id: i64, except: i64) -> AppResult<Option<Student>> {
    Ok(conn
        .query_row(
            &format!(
                "SELECT {COLUMNS} FROM student WHERE prev_id = ?1 AND id != ?2 ORDER BY id LIMIT 1"
            ),
            (prev_id, except),
            row_to_student,
        )
        .optional()?)
}

/// 잘못 이은 작년 학생을 바로잡을 때 고를 후보 (12-20 김지안): 지난 학년도의 같은 이름 학생
pub fn link_options(conn: &Connection, id: i64) -> AppResult<LinkOptions> {
    let s = get(conn, id)?;
    let current = match prev_of(conn, id)? {
        Some(p) => Some(get(conn, p)?),
        None => None,
    };
    let mut stmt = conn.prepare(&format!(
        "SELECT {COLUMNS} FROM student WHERE school_year = ?1 AND name = ?2 ORDER BY {}",
        seat_order("")
    ))?;
    let cands: Vec<Student> = stmt
        .query_map((s.school_year - 1, &s.name), row_to_student)?
        .collect::<Result<_, _>>()?;
    let mut options = Vec::with_capacity(cands.len());
    for c in cands {
        let linked_to = linked_from(conn, c.id, id)?;
        options.push(LinkOption {
            student: c,
            linked_to,
        });
    }
    Ok(LinkOptions { current, options })
}

/// 지난 학년도 학생을 바꾼다 (None = 잇지 않음). 고른 작년 학생이 다른 올해 학생과 이어져 있으면
/// 그 학생은 이 학생이 원래 이어져 있던 작년 학생과 서로 바꾼다. 상담 기록은 옮기지 않는다
pub fn relink(conn: &mut Connection, id: i64, prev_id: Option<i64>) -> AppResult<Student> {
    let tx = conn.transaction()?;
    let s = get(&tx, id)?;
    let old = prev_of(&tx, id)?;
    if let Some(p) = prev_id {
        let ps = get(&tx, p)?;
        if ps.school_year != s.school_year - 1 {
            return Err(AppError::Validation { field: "prev_id" });
        }
        if let Some(other) = linked_from(&tx, p, id)? {
            set_prev(&tx, other.id, old)?;
        }
    }
    set_prev(&tx, id, prev_id)?;
    tx.commit()?;
    get(conn, id)
}

/// 이 학생과 이어진 지난 학년도 학생들 (가까운 해부터). 고리가 생겨도 멈춘다.
pub fn past_ids(conn: &Connection, id: i64) -> AppResult<Vec<i64>> {
    let mut out: Vec<i64> = Vec::new();
    let mut cur = id;
    while out.len() < 20 {
        let prev: Option<i64> = conn
            .query_row("SELECT prev_id FROM student WHERE id = ?1", [cur], |r| {
                r.get(0)
            })
            .optional()?
            .flatten();
        match prev {
            Some(p) if p != id && !out.contains(&p) => {
                out.push(p);
                cur = p;
            }
            _ => break,
        }
    }
    Ok(out)
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct ClassCount {
    pub grade: i64,
    pub class_no: i64,
    pub count: i64,
}

/// 재학생이 있는 학년·반 (반에서 고르기의 학년·반 단추)
pub fn classes(conn: &Connection, school_year: i64) -> AppResult<Vec<ClassCount>> {
    let mut stmt = conn.prepare(
        "SELECT grade, class_no, count(*) FROM student
         WHERE school_year = ?1 AND status = 'enrolled' AND grade IS NOT NULL AND class_no IS NOT NULL
         GROUP BY grade, class_no ORDER BY grade, class_no",
    )?;
    let rows = stmt.query_map([school_year], |r| {
        Ok(ClassCount {
            grade: r.get(0)?,
            class_no: r.get(1)?,
            count: r.get(2)?,
        })
    })?;
    Ok(rows.collect::<Result<_, _>>()?)
}

/// 한 반의 재학생 (번호순)
pub fn class_students(
    conn: &Connection,
    school_year: i64,
    grade: i64,
    class_no: i64,
) -> AppResult<Vec<Student>> {
    let mut stmt = conn.prepare(&format!(
        "SELECT {COLUMNS} FROM student
         WHERE school_year = ?1 AND status = 'enrolled' AND grade = ?2 AND class_no = ?3
         ORDER BY {}",
        seat_order("")
    ))?;
    let rows = stmt.query_map((school_year, grade, class_no), row_to_student)?;
    Ok(rows.collect::<Result<_, _>>()?)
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
            grade: Some(grade),
            class_no: Some(class_no),
            number: Some(number),
            name: name.into(),
            sex: Some(Sex::F),
        }
    }

    pub fn name_only(name: &str) -> StudentInput {
        StudentInput {
            school_year: 2026,
            grade: None,
            class_no: None,
            number: None,
            name: name.into(),
            sex: None,
        }
    }

    #[test]
    fn name_only_student_can_be_added_once() {
        let c = db();
        let s = create(&c, &name_only("가상하늘")).unwrap();
        assert_eq!(
            (s.grade, s.class_no, s.number, s.sex),
            (None, None, None, None)
        );
        // 이름만 같은 학생을 또 추가하면 이미 있는 학생을 알려 준다
        assert_eq!(
            create(&c, &name_only("가상하늘")).unwrap_err(),
            AppError::DuplicateStudent { student_id: s.id }
        );
        // 번호가 있는 같은 이름 학생과는 다른 학생이다 (동명이인은 번호로 구분)
        create(&c, &input(1, 1, 1, "가상가")).unwrap();
        assert!(create(&c, &name_only("가상가")).is_ok());
        assert!(create(&c, &input(1, 2, 1, "가상하늘")).is_ok());
        // 명부는 학년·반·번호순, 번호가 빈 학생은 뒤에 이름순
        let names: Vec<_> = list(&c, 2026, false)
            .unwrap()
            .into_iter()
            .map(|s| s.name)
            .collect();
        assert_eq!(names, ["가상가", "가상하늘", "가상가", "가상하늘"]);
    }

    #[test]
    fn json_input_without_seat_is_name_only() {
        let s: StudentInput =
            serde_json::from_str(r#"{"school_year":2026,"name":"가상"}"#).unwrap();
        assert_eq!(s, name_only("가상"));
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
    fn classes_and_class_students_in_seat_order() {
        let c = db();
        create(&c, &input(2, 3, 15, "다")).unwrap();
        create(&c, &input(2, 3, 2, "라")).unwrap();
        create(&c, &input(1, 1, 1, "가")).unwrap();
        create(&c, &name_only("나")).unwrap();
        let cl = classes(&c, 2026).unwrap();
        assert_eq!(
            cl.iter()
                .map(|x| (x.grade, x.class_no, x.count))
                .collect::<Vec<_>>(),
            [(1, 1, 1), (2, 3, 2)]
        );
        let names: Vec<_> = class_students(&c, 2026, 2, 3)
            .unwrap()
            .into_iter()
            .map(|s| s.name)
            .collect();
        assert_eq!(names, ["라", "다"]);
    }

    #[test]
    fn past_ids_follow_prev_links() {
        let c = db();
        let a = create(&c, &input(1, 1, 1, "가")).unwrap();
        let mut next = input(2, 1, 1, "가");
        next.school_year = 2027;
        let b = create(&c, &next).unwrap();
        set_prev(&c, b.id, Some(a.id)).unwrap();
        assert_eq!(past_ids(&c, b.id).unwrap(), [a.id]);
        assert!(past_ids(&c, a.id).unwrap().is_empty());
        // 잘못 이어진 고리도 멈춘다
        set_prev(&c, a.id, Some(b.id)).unwrap();
        assert_eq!(past_ids(&c, b.id).unwrap(), [a.id]);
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

    #[test]
    fn relink_swaps_a_wrong_new_year_link() {
        let mut c = db();
        let y = |yr: i64, g: i64, cl: i64, n: i64| {
            let mut s = input(g, cl, n, "가상민준");
            s.school_year = yr;
            create(&c, &s).unwrap()
        };
        let a = y(2026, 2, 1, 7);
        let b = y(2026, 2, 4, 12);
        let x = y(2027, 3, 2, 7);
        let z = y(2027, 3, 1, 2);
        set_prev(&c, x.id, Some(a.id)).unwrap(); // 잘못 이음
        set_prev(&c, z.id, Some(b.id)).unwrap();
        let o = link_options(&c, x.id).unwrap();
        assert_eq!(o.current.as_ref().map(|s| s.id), Some(a.id));
        assert_eq!(o.options.len(), 2);
        assert_eq!(o.options[1].linked_to.as_ref().map(|s| s.id), Some(z.id));
        relink(&mut c, x.id, Some(b.id)).unwrap();
        assert_eq!(past_ids(&c, x.id).unwrap(), vec![b.id]);
        assert_eq!(past_ids(&c, z.id).unwrap(), vec![a.id], "서로 바뀜");
        relink(&mut c, x.id, None).unwrap();
        assert!(past_ids(&c, x.id).unwrap().is_empty());
        assert!(
            relink(&mut c, x.id, Some(z.id)).is_err(),
            "같은 학년도와는 못 이음"
        );
    }
}
