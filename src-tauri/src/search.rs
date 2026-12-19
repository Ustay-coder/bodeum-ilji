//! 상담 기록 ① 학생 찾기 (PRD FR-B05, FR-G02 · Tech Spec T9).
//!
//! 받는 검색어: 이름 일부("하늘"), 초성("ㄱㅎㄴ"), 학년·반·번호("2-3-15", "2 3 15", "2315").
//! 검색어가 비면 최근 상담한 학생 5명을 돌려준다.

use rusqlite::Connection;

use crate::app_error::AppResult;
use crate::students::{COLUMNS, Student, row_to_student, seat_order};

pub const MAX_HITS: usize = 8;
const RECENT: usize = 5;

/// 학년·반·번호 후보. 반·번호는 비어 있을 수 있다 ("2-3"은 2학년 3반 전체).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Seat {
    pub grade: i64,
    pub class_no: Option<i64>,
    pub number: Option<i64>,
}

fn valid(s: &Seat) -> bool {
    (1..=6).contains(&s.grade)
        && s.class_no.is_none_or(|c| (1..=30).contains(&c))
        && s.number.is_none_or(|n| (1..=99).contains(&n))
}

/// 숫자 검색어를 학년·반·번호 후보로 푼다. 숫자가 아니면 빈 목록.
pub fn parse_seat(q: &str) -> Vec<Seat> {
    let q = q.trim();
    if q.is_empty()
        || !q
            .chars()
            .all(|c| c.is_ascii_digit() || matches!(c, '-' | ' ' | '.' | '/'))
    {
        return vec![];
    }
    let parts: Vec<&str> = q
        .split(['-', ' ', '.', '/'])
        .filter(|p| !p.is_empty())
        .collect();
    let num = |s: &str| s.parse::<i64>().ok();
    let mut out = Vec::new();
    if parts.len() >= 2 {
        let seat = Seat {
            grade: num(parts[0]).unwrap_or(0),
            class_no: num(parts[1]),
            number: parts.get(2).and_then(|p| num(p)),
        };
        if parts.len() <= 3 {
            out.push(seat);
        }
    } else {
        // 붙여 쓴 숫자: 첫 자리는 학년, 나머지를 반(1~2자리)·번호(1~2자리)로 나눠 본다.
        let d = parts[0];
        let grade = num(&d[..1]).unwrap_or(0);
        let rest = &d[1..];
        match rest.len() {
            0 => out.push(Seat {
                grade,
                class_no: None,
                number: None,
            }),
            1 => out.push(Seat {
                grade,
                class_no: num(rest),
                number: None,
            }),
            _ => {
                for cut in 1..=2.min(rest.len() - 1) {
                    let (c, n) = rest.split_at(cut);
                    if n.len() <= 2 && !c.starts_with('0') {
                        out.push(Seat {
                            grade,
                            class_no: num(c),
                            number: num(n),
                        });
                    }
                }
                if rest.len() == 2 && !rest.starts_with('0') {
                    out.push(Seat {
                        grade,
                        class_no: num(rest),
                        number: None,
                    });
                }
            }
        }
    }
    out.retain(valid);
    out
}

fn is_initials(q: &str) -> bool {
    q.chars().all(|c| ('ㄱ'..='ㅎ').contains(&c))
}

pub(crate) fn like_escape(q: &str) -> String {
    q.replace('\\', "\\\\")
        .replace('%', "\\%")
        .replace('_', "\\_")
}

/// 이번 학년도에 쓰는 명부. 이번 학년도 명부가 없으면 가장 가까운 지난 학년도.
const YEAR: &str = "COALESCE((SELECT max(school_year) FROM student WHERE school_year <= ?1), (SELECT min(school_year) FROM student))";

pub fn search(conn: &Connection, q: &str, school_year: i64) -> AppResult<Vec<Student>> {
    let q: String = q.split_whitespace().collect::<Vec<_>>().join(" ");
    if q.is_empty() {
        return recent(conn);
    }
    let seats = parse_seat(&q);
    if !seats.is_empty() {
        let mut hits: Vec<Student> = Vec::new();
        let mut stmt = conn.prepare(&format!(
            "SELECT {COLUMNS} FROM student WHERE school_year = {YEAR} AND status = 'enrolled'
               AND grade = ?2 AND (?3 IS NULL OR class_no = ?3) AND (?4 IS NULL OR number = ?4)
             ORDER BY grade, class_no, number LIMIT ?5"
        ))?;
        // 번호까지 다 맞는 후보를 먼저 보여준다
        let mut ordered = seats.clone();
        ordered.sort_by_key(|s| (s.number.is_none(), s.class_no.is_none()));
        for s in ordered {
            let rows = stmt.query_map(
                (school_year, s.grade, s.class_no, s.number, MAX_HITS as i64),
                row_to_student,
            )?;
            for r in rows {
                let r = r?;
                if hits.len() < MAX_HITS && !hits.iter().any(|h| h.id == r.id) {
                    hits.push(r);
                }
            }
        }
        return Ok(hits);
    }
    let compact: String = q.chars().filter(|c| !c.is_whitespace()).collect();
    let (col, pat) = if is_initials(&compact) {
        ("name_chosung", like_escape(&compact))
    } else {
        ("replace(name, ' ', '')", like_escape(&compact))
    };
    // 앞부분이 맞는 학생을 먼저, 그다음 학년·반·번호 순
    let mut stmt = conn.prepare(&format!(
        "SELECT {COLUMNS} FROM student WHERE school_year = {YEAR} AND status = 'enrolled'
           AND {col} LIKE '%' || ?2 || '%' ESCAPE '\\'
         ORDER BY ({col} LIKE ?2 || '%' ESCAPE '\\') DESC, {} LIMIT ?3",
        seat_order("")
    ))?;
    let rows = stmt.query_map((school_year, pat, MAX_HITS as i64), row_to_student)?;
    Ok(rows.collect::<Result<_, _>>()?)
}

/// 최근 상담한 재학생 5명 (가장 최근 상담 순)
pub fn recent(conn: &Connection) -> AppResult<Vec<Student>> {
    let cols = COLUMNS
        .split(", ")
        .map(|c| format!("s.{c}"))
        .collect::<Vec<_>>()
        .join(", ");
    let mut stmt = conn.prepare(&format!(
        "SELECT {cols} FROM student s
           JOIN (SELECT student_id, max(occurred_at) AS last FROM counseling_record
                 WHERE deleted_at IS NULL GROUP BY student_id) r ON r.student_id = s.id
         WHERE s.status = 'enrolled' ORDER BY r.last DESC LIMIT ?1"
    ))?;
    let rows = stmt.query_map([RECENT as i64], row_to_student)?;
    Ok(rows.collect::<Result<_, _>>()?)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::students::tests::{db, input};
    use crate::students::{Status, create, set_status};

    fn names(v: &[Student]) -> Vec<&str> {
        v.iter().map(|s| s.name.as_str()).collect()
    }

    fn seed(c: &Connection) {
        for (g, cl, n, name) in [
            (2, 3, 15, "김하늘"),
            (2, 3, 2, "김한결"),
            (1, 4, 11, "정민서"),
            (2, 10, 5, "하윤"),
        ] {
            create(c, &input(g, cl, n, name)).unwrap();
        }
    }

    #[test]
    fn seat_patterns() {
        let s = |g, c, n| Seat {
            grade: g,
            class_no: c,
            number: n,
        };
        assert_eq!(parse_seat("2-3-15"), vec![s(2, Some(3), Some(15))]);
        assert_eq!(parse_seat("2 3 15"), vec![s(2, Some(3), Some(15))]);
        assert_eq!(parse_seat("2-3"), vec![s(2, Some(3), None)]);
        assert!(parse_seat("2315").contains(&s(2, Some(3), Some(15))));
        assert!(parse_seat("21005").contains(&s(2, Some(10), Some(5))));
        assert!(parse_seat("235").contains(&s(2, Some(3), Some(5))));
        assert!(parse_seat("하늘").is_empty());
        assert!(parse_seat("9-1-1").is_empty());
    }

    #[test]
    fn finds_by_name_part_initials_and_seat() {
        let c = db();
        seed(&c);
        assert_eq!(names(&search(&c, "하늘", 2026).unwrap()), ["김하늘"]);
        assert_eq!(names(&search(&c, "ㄱㅎㄴ", 2026).unwrap()), ["김하늘"]);
        assert_eq!(
            names(&search(&c, "ㄱㅎ", 2026).unwrap()),
            ["김한결", "김하늘"]
        );
        assert_eq!(names(&search(&c, "2-3-15", 2026).unwrap())[0], "김하늘");
        assert_eq!(names(&search(&c, "2315", 2026).unwrap())[0], "김하늘");
        assert_eq!(names(&search(&c, "21005", 2026).unwrap())[0], "하윤");
        // 이름 앞부분이 맞는 학생이 먼저
        assert_eq!(names(&search(&c, "하", 2026).unwrap())[0], "하윤");
    }

    #[test]
    fn like_wildcards_are_plain_text() {
        let c = db();
        seed(&c);
        assert!(search(&c, "%", 2026).unwrap().is_empty());
        assert!(search(&c, "_", 2026).unwrap().is_empty());
    }

    #[test]
    fn transferred_students_are_not_offered() {
        let c = db();
        seed(&c);
        let s = search(&c, "정민서", 2026).unwrap();
        set_status(&c, s[0].id, Status::Transferred).unwrap();
        assert!(search(&c, "정민서", 2026).unwrap().is_empty());
    }

    #[test]
    fn uses_this_years_roster_or_the_latest_earlier_one() {
        let c = db();
        seed(&c);
        // 2027학년도(1·2월에 미리 가져온 새 명부)가 있어도 2026학년도엔 2026 명부만
        let mut next = input(3, 3, 15, "김하늘");
        next.school_year = 2027;
        create(&c, &next).unwrap();
        assert_eq!(search(&c, "하늘", 2026).unwrap()[0].grade, Some(2));
        assert_eq!(search(&c, "하늘", 2027).unwrap()[0].grade, Some(3));
        // 2028학년도 명부가 아직 없으면 2027 명부
        assert_eq!(search(&c, "하늘", 2028).unwrap()[0].grade, Some(3));
    }

    #[test]
    fn caps_hits_at_eight() {
        let c = db();
        for n in 1..=12 {
            create(&c, &input(1, 1, n, &format!("가상{n}"))).unwrap();
        }
        assert_eq!(search(&c, "가상", 2026).unwrap().len(), MAX_HITS);
        assert_eq!(search(&c, "1-1", 2026).unwrap().len(), MAX_HITS);
    }
}
