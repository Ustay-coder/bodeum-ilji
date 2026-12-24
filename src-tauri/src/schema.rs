//! DB 스키마와 마이그레이션 (Tech Spec F, T16).
//!
//! 스키마 버전은 `PRAGMA user_version`으로 관리한다. 앱 시작 때 지금 버전 다음부터
//! 순서대로 한 트랜잭션 안에서 올린다. 앱보다 새 버전의 DB는 건드리지 않고 멈춘다.

use rusqlite::{Connection, TransactionBehavior};

use crate::error::OpenError;

/// 상담 분류 기본 목록 (PRD FR-C03)
pub const DEFAULT_CATEGORIES: [&str; 7] = [
    "신체 증상",
    "정신건강·정서",
    "성",
    "생활습관·비만",
    "흡연·음주",
    "감염병",
    "기타",
];

/// 조치 기본 목록 (PRD FR-C04)
pub const DEFAULT_ACTIONS: [&str; 8] = [
    "교실 복귀",
    "보건실 안정",
    "조퇴·귀가",
    "병원 의뢰",
    "담임 연락",
    "보호자 연락",
    "상담실·Wee클래스 연계",
    "기타",
];

/// v1: 시제품 전체 스키마. S2에서 만든 app_setting이 이미 있을 수 있어 IF NOT EXISTS를 쓴다.
const V1: &str = r#"
CREATE TABLE IF NOT EXISTS app_setting (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS student (
  id INTEGER PRIMARY KEY,
  school_year INTEGER NOT NULL CHECK (school_year BETWEEN 2000 AND 2100),
  grade INTEGER NOT NULL CHECK (grade BETWEEN 1 AND 6),
  class_no INTEGER NOT NULL CHECK (class_no BETWEEN 1 AND 30),
  number INTEGER NOT NULL CHECK (number BETWEEN 1 AND 99),
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 30),
  name_chosung TEXT NOT NULL,
  sex TEXT NOT NULL CHECK (sex IN ('F','M')),
  status TEXT NOT NULL DEFAULT 'enrolled'
    CHECK (status IN ('enrolled','transferred','graduated')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (school_year, grade, class_no, number)
);

CREATE TABLE IF NOT EXISTS category (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE CHECK (length(name) BETWEEN 1 AND 30),
  sort_order INTEGER NOT NULL,
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1))
);

CREATE TABLE IF NOT EXISTS action (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE CHECK (length(name) BETWEEN 1 AND 30),
  sort_order INTEGER NOT NULL,
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1))
);

CREATE TABLE IF NOT EXISTS counseling_record (
  id INTEGER PRIMARY KEY,
  student_id INTEGER NOT NULL REFERENCES student(id),
  occurred_at INTEGER NOT NULL,
  chief_complaint TEXT CHECK (length(chief_complaint) <= 100),
  body TEXT NOT NULL CHECK (length(body) BETWEEN 1 AND 4000),
  action_memo TEXT CHECK (length(action_memo) <= 500),
  prev_record_id INTEGER REFERENCES counseling_record(id),
  group_id TEXT,
  deleted_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS record_category (
  record_id INTEGER NOT NULL REFERENCES counseling_record(id) ON DELETE CASCADE,
  category_id INTEGER NOT NULL REFERENCES category(id),
  PRIMARY KEY (record_id, category_id)
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS record_action (
  record_id INTEGER NOT NULL REFERENCES counseling_record(id) ON DELETE CASCADE,
  action_id INTEGER NOT NULL REFERENCES action(id),
  PRIMARY KEY (record_id, action_id)
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS draft (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  step INTEGER NOT NULL CHECK (step BETWEEN 1 AND 6),
  payload TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_record_time
  ON counseling_record(occurred_at) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_record_student
  ON counseling_record(student_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_record_group
  ON counseling_record(group_id) WHERE group_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_student_chosung
  ON student(school_year, status, name_chosung);
CREATE INDEX IF NOT EXISTS idx_record_category_category
  ON record_category(category_id);
CREATE INDEX IF NOT EXISTS idx_record_action_action
  ON record_action(action_id);
"#;

/// 버전 순서대로의 마이그레이션. 한번 배포한 항목은 고치지 않고 뒤에 추가만 한다.
const MIGRATIONS: &[fn(&Connection) -> rusqlite::Result<()>] = &[v1, v2, v3, v4, v5];

/// v2 (12-19 김지안: 이름만으로 등록): 학년·반·번호·성별을 비워도 되게 student를 다시 만든다.
/// SQLite는 NOT NULL을 풀 수 없어 새 표로 옮긴다. 상담 기록의 학생 참조(id)는 그대로다.
/// 바깥 키 검사는 migrate가 끄고 옮긴 뒤 foreign_key_check로 확인한다 (SQLite 표 바꾸기 절차).
const V2: &str = r#"
CREATE TABLE student_v2 (
  id INTEGER PRIMARY KEY,
  school_year INTEGER NOT NULL CHECK (school_year BETWEEN 2000 AND 2100),
  grade INTEGER CHECK (grade BETWEEN 1 AND 6),
  class_no INTEGER CHECK (class_no BETWEEN 1 AND 30),
  number INTEGER CHECK (number BETWEEN 1 AND 99),
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 30),
  name_chosung TEXT NOT NULL,
  sex TEXT CHECK (sex IN ('F','M')),
  status TEXT NOT NULL DEFAULT 'enrolled'
    CHECK (status IN ('enrolled','transferred','graduated')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (school_year, grade, class_no, number)
);
INSERT INTO student_v2 (id, school_year, grade, class_no, number, name, name_chosung, sex, status, created_at, updated_at)
  SELECT id, school_year, grade, class_no, number, name, name_chosung, sex, status, created_at, updated_at FROM student;
DROP TABLE student;
ALTER TABLE student_v2 RENAME TO student;
CREATE INDEX idx_student_chosung ON student(school_year, status, name_chosung);
CREATE INDEX idx_student_name ON student(school_year, name);
"#;

fn v2(conn: &Connection) -> rusqlite::Result<()> {
    conn.execute_batch(V2)
}

/// v3 (PRD v0.4 현장 보완, 12-19):
/// - student.prev_id: 새 학년도 명부의 학생을 작년 학년도 학생과 잇는다 (FR-B07). 학생 이력이 이어진다.
/// - medicine: 약품 현황 (FR-H). 이름+단위가 같으면 같은 약품.
/// - import_batch, counseling_record.import_batch_id·import_key: 기존 기록 가져오기 (FR-I).
///   묶음째 되돌리기와 같은 줄 다시 가져오기 막기에 쓴다.
const V3: &str = r#"
ALTER TABLE student ADD COLUMN prev_id INTEGER REFERENCES student(id);
CREATE INDEX idx_student_prev ON student(prev_id) WHERE prev_id IS NOT NULL;
CREATE INDEX idx_student_seat ON student(school_year, grade, class_no, number);

CREATE TABLE medicine (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 50),
  unit TEXT NOT NULL DEFAULT '' CHECK (length(unit) <= 10),
  purchased INTEGER NOT NULL DEFAULT 0 CHECK (purchased BETWEEN 0 AND 999999),
  on_hand INTEGER NOT NULL DEFAULT 0 CHECK (on_hand BETWEEN 0 AND 999999),
  memo TEXT NOT NULL DEFAULT '' CHECK (length(memo) <= 200),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (name, unit)
);

CREATE TABLE import_batch (
  id INTEGER PRIMARY KEY,
  file_name TEXT NOT NULL,
  record_count INTEGER NOT NULL,
  student_count INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  undone_at INTEGER
);
ALTER TABLE counseling_record ADD COLUMN import_batch_id INTEGER REFERENCES import_batch(id);
ALTER TABLE student ADD COLUMN import_batch_id INTEGER REFERENCES import_batch(id);
ALTER TABLE counseling_record ADD COLUMN import_key TEXT;
CREATE INDEX idx_record_import_key ON counseling_record(import_key) WHERE import_key IS NOT NULL;
CREATE INDEX idx_record_batch ON counseling_record(import_batch_id) WHERE import_batch_id IS NOT NULL;
"#;

fn v3(conn: &Connection) -> rusqlite::Result<()> {
    conn.execute_batch(V3)
}

/// v4 (PRD v0.5 현장 2차 보완, 12-21):
/// - medicine.expires_on: 유통기한 "YYYY-MM-DD" (FR-J01). 비어 있으면 NULL.
/// - transport: 응급환자 후송 기록 (FR-J03). 학생은 명부에서 고르거나(student_id) 이름만 적는다.
///   명부 학생을 골라도 그때의 이름·학년·반을 같이 남겨, 학생 정보가 바뀌어도 기록은 그대로 읽힌다.
const V4: &str = r#"
ALTER TABLE medicine ADD COLUMN expires_on TEXT CHECK (expires_on IS NULL OR length(expires_on) = 10);
CREATE INDEX idx_medicine_expires ON medicine(expires_on) WHERE expires_on IS NOT NULL;

CREATE TABLE transport (
  id INTEGER PRIMARY KEY,
  occurred_at INTEGER NOT NULL,
  student_id INTEGER REFERENCES student(id),
  student_name TEXT NOT NULL CHECK (length(student_name) BETWEEN 1 AND 30),
  grade INTEGER,
  class_no INTEGER,
  symptom TEXT NOT NULL DEFAULT '' CHECK (length(symptom) <= 500),
  first_aid TEXT NOT NULL DEFAULT '' CHECK (length(first_aid) <= 500),
  hospital TEXT NOT NULL DEFAULT '' CHECK (length(hospital) <= 50),
  method TEXT NOT NULL DEFAULT '' CHECK (length(method) <= 20),
  result TEXT NOT NULL DEFAULT '' CHECK (length(result) <= 1000),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX idx_transport_time ON transport(occurred_at);
"#;

fn v4(conn: &Connection) -> rusqlite::Result<()> {
    conn.execute_batch(V4)
}

/// v5 (v0.1.9 FR-L): 할 일. due_on은 PC 날짜 "YYYY-MM-DD"라 문자열 비교가 곧 날짜 비교다.
const V5: &str = r#"
CREATE TABLE todo (
  id INTEGER PRIMARY KEY,
  due_on TEXT NOT NULL CHECK (length(due_on) = 10),
  title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 100),
  memo TEXT NOT NULL DEFAULT '' CHECK (length(memo) <= 500),
  done_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX idx_todo_due ON todo(due_on);
"#;

fn v5(conn: &Connection) -> rusqlite::Result<()> {
    conn.execute_batch(V5)
}

pub const LATEST_VERSION: i64 = MIGRATIONS.len() as i64;

fn v1(conn: &Connection) -> rusqlite::Result<()> {
    conn.execute_batch(V1)?;
    seed_lookup(conn, "category", &DEFAULT_CATEGORIES)?;
    seed_lookup(conn, "action", &DEFAULT_ACTIONS)?;
    Ok(())
}

fn seed_lookup(conn: &Connection, table: &str, names: &[&str]) -> rusqlite::Result<()> {
    let sql =
        format!("INSERT OR IGNORE INTO {table} (name, sort_order, active) VALUES (?1, ?2, 1)");
    let mut stmt = conn.prepare(&sql)?;
    for (i, name) in names.iter().enumerate() {
        stmt.execute((name, (i as i64 + 1) * 10))?;
    }
    Ok(())
}

pub fn user_version(conn: &Connection) -> rusqlite::Result<i64> {
    conn.query_row("PRAGMA user_version", [], |r| r.get(0))
}

/// DB를 최신 스키마로 올린다. 실패하면 그 트랜잭션은 모두 되돌린다.
pub fn migrate(conn: &mut Connection) -> Result<(), OpenError> {
    let current = user_version(conn).map_err(|_| OpenError::DbUnreadable)?;
    if current > LATEST_VERSION {
        return Err(OpenError::DbNewerVersion);
    }
    if current == LATEST_VERSION {
        return Ok(());
    }
    // 표를 새로 만들어 옮기는 단계가 있어 바깥 키 검사를 잠깐 끈다 (트랜잭션 밖에서만 바뀜).
    // 옮긴 뒤 foreign_key_check가 비어 있어야 커밋한다.
    let fk_on: bool = conn
        .query_row("PRAGMA foreign_keys", [], |r| r.get(0))
        .map_err(|_| OpenError::Storage)?;
    conn.execute_batch("PRAGMA foreign_keys = OFF;")
        .map_err(|_| OpenError::Storage)?;
    let result = (|| {
        let tx = conn
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(|_| OpenError::Storage)?;
        for (i, step) in MIGRATIONS.iter().enumerate().skip(current as usize) {
            step(&tx).map_err(|_| OpenError::Storage)?;
            tx.pragma_update(None, "user_version", i as i64 + 1)
                .map_err(|_| OpenError::Storage)?;
        }
        let broken: i64 = tx
            .query_row("SELECT count(*) FROM pragma_foreign_key_check", [], |r| {
                r.get(0)
            })
            .map_err(|_| OpenError::Storage)?;
        if broken > 0 {
            return Err(OpenError::Storage);
        }
        tx.commit().map_err(|_| OpenError::Storage)
    })();
    if fk_on {
        conn.execute_batch("PRAGMA foreign_keys = ON;")
            .map_err(|_| OpenError::Storage)?;
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fresh() -> Connection {
        let mut c = Connection::open_in_memory().unwrap();
        c.execute_batch("PRAGMA foreign_keys = ON;").unwrap();
        migrate(&mut c).unwrap();
        c
    }

    fn names(c: &Connection, table: &str) -> Vec<String> {
        let mut s = c
            .prepare(&format!("SELECT name FROM {table} ORDER BY sort_order"))
            .unwrap();
        s.query_map([], |r| r.get(0))
            .unwrap()
            .map(Result::unwrap)
            .collect()
    }

    fn add_student(
        c: &Connection,
        grade: i64,
        class_no: i64,
        number: i64,
    ) -> rusqlite::Result<i64> {
        c.execute(
            "INSERT INTO student (school_year, grade, class_no, number, name, name_chosung, sex, created_at, updated_at)
             VALUES (2026, ?1, ?2, ?3, '가상학생', 'ㄱㅅㅎㅅ', 'F', 0, 0)",
            (grade, class_no, number),
        )?;
        Ok(c.last_insert_rowid())
    }

    #[test]
    fn fresh_db_gets_latest_version_and_default_lists() {
        let c = fresh();
        assert_eq!(user_version(&c).unwrap(), LATEST_VERSION);
        assert_eq!(names(&c, "category"), DEFAULT_CATEGORIES);
        assert_eq!(names(&c, "action"), DEFAULT_ACTIONS);
    }

    #[test]
    fn running_again_changes_nothing() {
        let mut c = fresh();
        migrate(&mut c).unwrap();
        assert_eq!(names(&c, "category").len(), DEFAULT_CATEGORIES.len());
        assert_eq!(names(&c, "action").len(), DEFAULT_ACTIONS.len());
    }

    #[test]
    fn upgrades_s2_database_and_keeps_its_settings() {
        // S2 설치 파일이 만든 DB: user_version 0, app_setting만 있음
        let mut c = Connection::open_in_memory().unwrap();
        c.execute_batch(
            "CREATE TABLE app_setting (key TEXT PRIMARY KEY, value TEXT NOT NULL);
             INSERT INTO app_setting VALUES ('marker', '보존');",
        )
        .unwrap();
        migrate(&mut c).unwrap();
        let v: String = c
            .query_row(
                "SELECT value FROM app_setting WHERE key = 'marker'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(v, "보존");
        assert_eq!(user_version(&c).unwrap(), LATEST_VERSION);
    }

    #[test]
    fn v1_database_with_records_upgrades_to_optional_seats() {
        // S5~S8 설치 파일이 만든 v1 DB: 학생·상담 기록이 있는 상태에서 v2로 올린다
        let mut c = Connection::open_in_memory().unwrap();
        c.execute_batch("PRAGMA foreign_keys = ON;").unwrap();
        {
            let tx = c.transaction().unwrap();
            v1(&tx).unwrap();
            tx.pragma_update(None, "user_version", 1).unwrap();
            tx.commit().unwrap();
        }
        let sid = add_student(&c, 2, 3, 15).unwrap();
        c.execute(
            "INSERT INTO counseling_record (student_id, occurred_at, body, created_at, updated_at) VALUES (?1, 0, '내용', 0, 0)",
            [sid],
        )
        .unwrap();
        assert!(c.execute("INSERT INTO student (school_year, name, name_chosung, created_at, updated_at) VALUES (2026, '가', 'ㄱ', 0, 0)", []).is_err());

        migrate(&mut c).unwrap();
        assert_eq!(user_version(&c).unwrap(), LATEST_VERSION);
        let (n, g): (i64, i64) = c
            .query_row("SELECT count(*), max(s.grade) FROM counseling_record r JOIN student s ON s.id = r.student_id", [], |r| Ok((r.get(0)?, r.get(1)?)))
            .unwrap();
        assert_eq!((n, g), (1, 2), "기록과 학생 연결이 그대로");
        // 이제 이름만으로 넣을 수 있고, 바깥 키 검사도 그대로 살아 있다
        c.execute("INSERT INTO student (school_year, name, name_chosung, created_at, updated_at) VALUES (2026, '가', 'ㄱ', 0, 0)", []).unwrap();
        assert!(c.execute("INSERT INTO counseling_record (student_id, occurred_at, body, created_at, updated_at) VALUES (999, 0, '내용', 0, 0)", []).is_err());
        assert!(
            add_student(&c, 2, 3, 15).is_err(),
            "같은 자리는 여전히 한 명"
        );
        let fk_problems: i64 = c
            .query_row("SELECT count(*) FROM pragma_foreign_key_check", [], |r| {
                r.get(0)
            })
            .unwrap();
        assert_eq!(fk_problems, 0);
    }

    #[test]
    fn v4_database_gets_todos_and_keeps_its_records() {
        // v0.1.4~v0.1.8이 만든 DB
        let mut c = Connection::open_in_memory().unwrap();
        for step in [v1, v2, v3, v4] {
            step(&c).unwrap();
        }
        c.pragma_update(None, "user_version", 4).unwrap();
        let sid = add_student(&c, 2, 3, 15).unwrap();
        c.execute(
            "INSERT INTO transport (occurred_at, student_id, student_name, created_at, updated_at) VALUES (0, ?1, '가상', 0, 0)",
            [sid],
        )
        .unwrap();
        migrate(&mut c).unwrap();
        assert_eq!(user_version(&c).unwrap(), LATEST_VERSION);
        let count = |table: &str| -> i64 {
            c.query_row(&format!("SELECT count(*) FROM {table}"), [], |r| r.get(0))
                .unwrap()
        };
        assert_eq!(
            (count("student"), count("transport"), count("todo")),
            (1, 1, 0)
        );
    }

    #[test]
    fn newer_database_is_left_alone() {
        let mut c = Connection::open_in_memory().unwrap();
        c.pragma_update(None, "user_version", LATEST_VERSION + 1)
            .unwrap();
        assert_eq!(migrate(&mut c).unwrap_err(), OpenError::DbNewerVersion);
        let tables: i64 = c
            .query_row(
                "SELECT count(*) FROM sqlite_master WHERE type = 'table'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(tables, 0);
    }

    #[test]
    fn same_seat_number_in_a_school_year_is_one_student() {
        let c = fresh();
        add_student(&c, 2, 3, 15).unwrap();
        assert!(add_student(&c, 2, 3, 15).is_err());
        assert!(add_student(&c, 2, 3, 16).is_ok());
    }

    #[test]
    fn student_fields_are_checked() {
        let c = fresh();
        let bad_sex = c.execute(
            "INSERT INTO student (school_year, grade, class_no, number, name, name_chosung, sex, created_at, updated_at)
             VALUES (2026, 1, 1, 1, '가상', 'ㄱㅅ', 'X', 0, 0)",
            [],
        );
        assert!(bad_sex.is_err());
        assert!(add_student(&c, 7, 1, 1).is_err(), "학년은 1~6");
    }

    #[test]
    fn record_needs_body_and_a_real_student() {
        let c = fresh();
        let sid = add_student(&c, 1, 1, 1).unwrap();
        let insert = |student: i64, body: &str| {
            c.execute(
                "INSERT INTO counseling_record (student_id, occurred_at, body, created_at, updated_at)
                 VALUES (?1, 0, ?2, 0, 0)",
                (student, body),
            )
        };
        assert!(insert(sid, "").is_err(), "상담 내용은 필수");
        assert!(insert(sid + 999, "내용").is_err(), "없는 학생");
        assert!(insert(sid, &"가".repeat(4001)).is_err(), "4,000자 초과");
        assert!(insert(sid, &"가".repeat(4000)).is_ok());
    }

    #[test]
    fn record_links_follow_the_record() {
        let c = fresh();
        let sid = add_student(&c, 1, 1, 1).unwrap();
        c.execute(
            "INSERT INTO counseling_record (student_id, occurred_at, body, created_at, updated_at)
             VALUES (?1, 0, '내용', 0, 0)",
            [sid],
        )
        .unwrap();
        let rid = c.last_insert_rowid();
        c.execute("INSERT INTO record_category VALUES (?1, 1), (?1, 2)", [rid])
            .unwrap();
        c.execute("INSERT INTO record_action VALUES (?1, 1)", [rid])
            .unwrap();
        assert!(
            c.execute("INSERT INTO record_category VALUES (?1, 999)", [rid])
                .is_err()
        );

        c.execute("DELETE FROM counseling_record WHERE id = ?1", [rid])
            .unwrap();
        let left: i64 = c
            .query_row(
                "SELECT (SELECT count(*) FROM record_category) + (SELECT count(*) FROM record_action)",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(left, 0);
    }

    #[test]
    fn only_one_draft_row() {
        let c = fresh();
        c.execute("INSERT INTO draft VALUES (1, 1, '{}', 0)", [])
            .unwrap();
        assert!(
            c.execute("INSERT INTO draft VALUES (2, 1, '{}', 0)", [])
                .is_err()
        );
        assert!(c.execute("UPDATE draft SET step = 7", []).is_err());
    }
}
