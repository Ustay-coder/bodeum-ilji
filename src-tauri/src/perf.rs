//! S8 성능 측정 (Tech Spec A·I, NFR-07·10). 가상 학생 3,000명·상담 10,000건, 암호화 DB.
//!
//! 평소 `cargo test`에서는 건너뛴다. 재려면:
//!   cargo test --release --lib perf -- --ignored --nocapture
//! Windows CI는 DPAPI 키로, 그 밖에서는 시험용 키 감싸기로 같은 SQLCipher DB를 쓴다.
//! 실제 학생 데이터는 쓰지 않는다 (이름은 무작위 조합).

#![cfg(test)]

use std::path::Path;
use std::time::{Duration, Instant};

use rusqlite::{Connection, params};
use zeroize::Zeroizing;

use crate::error::OpenError;
use crate::logbook::{self, Filter};
use crate::records::{self, LookupKind, NewRecord};
use crate::secure::KeyWrap;
use crate::{export, search, storage};

pub const STUDENTS: usize = 3_000;
pub const RECORDS: usize = 10_000;
const YEAR: i64 = 2026;
const DAY: i64 = 86_400_000;
/// 기준 시각: 2026-12-18 12:00 KST
const NOW: i64 = 1_797_562_800_000;
const TODAY: (i64, i64) = (1_797_519_600_000, 1_797_606_000_000);
const WEEK: (i64, i64) = (1_797_174_000_000, 1_797_174_000_000 + 7 * DAY);
const MONTH: (i64, i64) = (1_796_050_800_000, 1_798_729_200_000);
const SCHOOL_YEAR: (i64, i64) = (1_772_290_800_000, 1_803_826_800_000);
const FIRST_DAY: i64 = 1_740_754_800_000; // 2025-03-01

/// 시험용 키 감싸기 (Windows가 아닌 곳). 실제 앱은 DPAPI.
#[allow(dead_code)]
struct TestWrap;
impl KeyWrap for TestWrap {
    fn wrap(&self, plain: &[u8]) -> Result<Vec<u8>, OpenError> {
        Ok(plain.iter().map(|b| b ^ 0x5A).collect())
    }
    fn unwrap(&self, blob: &[u8]) -> Result<Zeroizing<Vec<u8>>, OpenError> {
        Ok(Zeroizing::new(blob.iter().map(|b| b ^ 0x5A).collect()))
    }
}

fn wrap() -> &'static dyn KeyWrap {
    #[cfg(windows)]
    {
        &crate::secure::Dpapi
    }
    #[cfg(not(windows))]
    {
        &TestWrap
    }
}

/// 재현되는 가짜 난수
struct Rng(u64);
impl Rng {
    fn next(&mut self) -> u64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        self.0
    }
    fn pick<'a, T>(&mut self, v: &'a [T]) -> &'a T {
        &v[(self.next() % v.len() as u64) as usize]
    }
    fn below(&mut self, n: i64) -> i64 {
        (self.next() % n as u64) as i64
    }
}

const SUR: [&str; 12] = [
    "김", "이", "박", "최", "정", "강", "조", "윤", "장", "임", "한", "오",
];
const GIVEN: [&str; 24] = [
    "하늘", "서준", "민서", "지우", "유진", "도윤", "하은", "지민", "도현", "예린", "서연", "지호",
    "수아", "시우", "하린", "준우", "다은", "건우", "채원", "현우", "윤서", "우진", "지안", "은우",
];
const COMPLAINTS: [&str; 12] = [
    "두통",
    "복통",
    "발열",
    "찰과상",
    "어지러움",
    "인후통",
    "생리통",
    "불안",
    "교우 관계 고민",
    "코피",
    "기침",
    "식욕 부진",
];
const BODIES: [&str; 6] = [
    "2교시부터 머리가 아프다고 함. 체온 36.8도. 30분 안정 후 호전되어 교실로 돌아감.",
    "점심 후 복통 호소. 따뜻한 물 제공하고 20분 누워 쉼. 담임에게 알림.",
    "체육 시간 무릎 찰과상. 소독 후 밴드. 내일 다시 확인하기로 함.",
    "체온 38.2도, 기침. 보호자와 통화 후 조퇴. 내일 등교 전 상태 연락 부탁드림.",
    "친구와 다툰 뒤 속상하다고 함. 이야기를 나누고 담임과 상담실에 알림.",
    "아침을 거르고 등교해 어지러움. 간식 제공 후 안정, 식습관 안내.",
];

/// 데이터 폴더에 암호화 DB를 만들고 가상 데이터를 채운다
fn seed(dir: &Path) -> Connection {
    let mut c = storage::open_or_create(dir, wrap()).expect("DB 열기");
    let cats: Vec<i64> = records::lookup_active(&c, LookupKind::Category)
        .unwrap()
        .iter()
        .map(|x| x.id)
        .collect();
    let acts: Vec<i64> = records::lookup_active(&c, LookupKind::Action)
        .unwrap()
        .iter()
        .map(|x| x.id)
        .collect();
    let mut r = Rng(0x9E37_79B9_7F4A_7C15);
    let tx = c.transaction().unwrap();
    {
        // 6개 학년 × 20반 × 25명 = 3,000명
        let mut st = tx
            .prepare(
                "INSERT INTO student (school_year, grade, class_no, number, name, name_chosung, sex, status, created_at, updated_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 'enrolled', ?8, ?8)",
            )
            .unwrap();
        let mut n = 0;
        'outer: for g in 1..=6 {
            for cl in 1..=20 {
                for no in 1..=25 {
                    let name = format!("{}{}", r.pick(&SUR), r.pick(&GIVEN));
                    let sex = if r.below(2) == 0 { "F" } else { "M" };
                    st.execute(params![
                        YEAR,
                        g,
                        cl,
                        no,
                        name,
                        crate::chosung::chosung(&name),
                        sex,
                        NOW
                    ])
                    .unwrap();
                    n += 1;
                    if n == STUDENTS {
                        break 'outer;
                    }
                }
            }
        }
        let mut rec = tx
            .prepare(
                "INSERT INTO counseling_record (student_id, occurred_at, chief_complaint, body, action_memo, created_at, updated_at)
                 VALUES (?1, ?2, ?3, ?4, NULL, ?2, ?2)",
            )
            .unwrap();
        let mut rc = tx
            .prepare(
                "INSERT OR IGNORE INTO record_category (record_id, category_id) VALUES (?1, ?2)",
            )
            .unwrap();
        let mut ra = tx
            .prepare("INSERT OR IGNORE INTO record_action (record_id, action_id) VALUES (?1, ?2)")
            .unwrap();
        let span = NOW - FIRST_DAY;
        for _ in 0..RECORDS {
            // 자주 오는 학생이 있도록 앞쪽 학생에 조금 몰리게
            let sid = 1 + (r.below(STUDENTS as i64) * r.below(STUDENTS as i64)) / STUDENTS as i64;
            let at = FIRST_DAY + r.below(span);
            let body = format!("{} {}", r.pick(&BODIES), r.pick(&BODIES));
            rec.execute(params![sid, at, r.pick(&COMPLAINTS), body])
                .unwrap();
            let id = tx.last_insert_rowid();
            rc.execute(params![id, r.pick(&cats)]).unwrap();
            if r.below(4) == 0 {
                rc.execute(params![id, r.pick(&cats)]).unwrap();
            }
            ra.execute(params![id, r.pick(&acts)]).unwrap();
            if r.below(3) == 0 {
                ra.execute(params![id, r.pick(&acts)]).unwrap();
            }
        }
    }
    tx.commit().unwrap();
    c
}

struct Line {
    name: &'static str,
    median: Duration,
    worst: Duration,
    /// 예산 판정 값: 10번 이상 재면 가장 느린 한 번을 뺀 최악(Windows 러너의 디스크 동기화 한 번 튐 방지), 아니면 최악
    judged: Duration,
    budget_ms: u128,
    note: String,
}

fn measure<T>(
    name: &'static str,
    budget_ms: u128,
    runs: usize,
    mut f: impl FnMut() -> T,
    note: impl Fn(&T) -> String,
) -> Line {
    let mut times = Vec::with_capacity(runs);
    let mut last = None;
    if runs >= 10 {
        f(); // 데우기 한 번 (재지 않음)
    }
    for _ in 0..runs {
        let t = Instant::now();
        let out = f();
        times.push(t.elapsed());
        last = Some(out);
    }
    times.sort();
    Line {
        name,
        median: times[times.len() / 2],
        worst: *times.last().unwrap(),
        judged: if times.len() >= 10 {
            times[times.len() - 2]
        } else {
            *times.last().unwrap()
        },
        budget_ms,
        note: last.map(|x| note(&x)).unwrap_or_default(),
    }
}

fn filter(range: (i64, i64)) -> Filter {
    Filter {
        from: range.0,
        to: range.1,
        ..Default::default()
    }
}

#[test]
#[ignore = "성능 측정: cargo test --release --lib perf -- --ignored --nocapture"]
fn perf_budgets_with_3000_students_and_10000_records() {
    let dir = tempfile::tempdir().unwrap();
    let t = Instant::now();
    let c = seed(dir.path());
    let seeded = t.elapsed();
    let total: i64 = c
        .query_row("SELECT count(*) FROM counseling_record", [], |r| r.get(0))
        .unwrap();
    assert_eq!(total as usize, RECORDS);
    drop(c);

    let mut lines = Vec::new();
    // 앱 시작 중 DB 부분: 키 풀기 + 열기 + 마이그레이션 확인 + 휴지통 정리 (전체 시작 3초 예산의 일부)
    lines.push(measure(
        "앱 시작 (DB 열기)",
        1000,
        5,
        || {
            let c = storage::open_or_create(dir.path(), wrap()).unwrap();
            logbook::purge_trash(&c, NOW).unwrap();
            c
        },
        |_| String::new(),
    ));
    let mut c = storage::open_or_create(dir.path(), wrap()).unwrap();

    // 학생 자동완성 0.2초 (NFR-10)
    for (name, q) in [
        ("학생 찾기: 이름 '하늘'", "하늘"),
        ("학생 찾기: 성 '김'", "김"),
        ("학생 찾기: 초성 'ㄱㅎㄴ'", "ㄱㅎㄴ"),
        ("학생 찾기: 번호 '2-3-15'", "2-3-15"),
        ("학생 찾기: 번호 '2315'", "2315"),
        ("학생 찾기: 빈칸(최근 학생)", ""),
    ] {
        lines.push(measure(
            name,
            200,
            30,
            || search::search(&c, q, YEAR).unwrap(),
            |v| format!("{}명", v.len()),
        ));
    }

    // 조건 검색 1초 (NFR-07)
    let year_kw = Filter {
        keyword: Some("두통".into()),
        ..filter(SCHOOL_YEAR)
    };
    let year_narrow = Filter {
        grades: vec![2],
        category_ids: vec![1],
        ..filter(SCHOOL_YEAR)
    };
    let year_name = Filter {
        keyword: Some("김하늘".into()),
        ..filter(SCHOOL_YEAR)
    };
    for (name, f) in [
        ("일지 목록: 오늘", filter(TODAY)),
        ("일지 목록: 이번 주", filter(WEEK)),
        ("일지 목록: 이번 달", filter(MONTH)),
        ("일지 목록: 올해 학년도", filter(SCHOOL_YEAR)),
        ("일지 목록: 학년도 + '두통'", year_kw),
        ("일지 목록: 학년도 + 이름 검색", year_name),
        ("일지 목록: 학년도 + 2학년·분류", year_narrow),
    ] {
        lines.push(measure(
            name,
            1000,
            10,
            || logbook::search(&c, &f).unwrap(),
            |r| format!("{}건", r.total),
        ));
    }

    let busiest: i64 = c
        .query_row(
            "SELECT student_id FROM counseling_record GROUP BY student_id ORDER BY count(*) DESC LIMIT 1",
            [],
            |r| r.get(0),
        )
        .unwrap();
    lines.push(measure(
        "학생 이력 (가장 많은 학생)",
        1000,
        10,
        || logbook::student_history(&c, busiest).unwrap(),
        |h| format!("{}건", h.records.len()),
    ));
    lines.push(measure(
        "학생 명부 (3,000명, 건수·최근)",
        1000,
        5,
        || logbook::roster(&c, YEAR, false).unwrap(),
        |v| format!("{}명", v.len()),
    ));

    // 저장 0.5초
    let cat = records::lookup_active(&c, LookupKind::Category).unwrap()[0].id;
    let act = records::lookup_active(&c, LookupKind::Action).unwrap()[0].id;
    let rec = |ids: Vec<i64>| NewRecord {
        student_ids: ids,
        occurred_at: NOW,
        category_ids: vec![cat],
        chief_complaint: Some("두통".into()),
        body: BODIES[0].into(),
        action_ids: vec![act],
        action_memo: None,
    };
    lines.push(measure(
        "상담 저장 (1명)",
        500,
        20,
        || records::create(&mut c, &rec(vec![10])).unwrap(),
        |_| String::new(),
    ));
    lines.push(measure(
        "상담 저장 (3명 함께)",
        500,
        10,
        || records::create(&mut c, &rec(vec![11, 12, 13])).unwrap(),
        |_| String::new(),
    ));
    lines.push(measure(
        "임시 저장",
        500,
        20,
        || records::draft_save(&c, 4, &format!(r#"{{"body":"{}"}}"#, "가".repeat(2000))).unwrap(),
        |_| String::new(),
    ));

    // 내보내기 (예산 밖, 참고용 5초)
    let out = dir.path().join("year.xlsx");
    lines.push(measure(
        "엑셀 저장: 올해 학년도",
        5000,
        3,
        || export::write_xlsx(&c, &filter(SCHOOL_YEAR), &out, 540).unwrap(),
        |n| format!("{n}줄"),
    ));
    lines.push(measure(
        "인쇄 목록: 올해 학년도",
        3000,
        3,
        || export::print_rows(&c, &filter(SCHOOL_YEAR)).unwrap(),
        |p| {
            format!(
                "{}건{}",
                p.items.len(),
                if p.truncated { " (잘림)" } else { "" }
            )
        },
    ));

    println!(
        "\nPERF 가상 학생 {STUDENTS}명 · 상담 {RECORDS}건 · 채우기 {:.1}초",
        seeded.as_secs_f64()
    );
    println!("PERF | 항목 | 중간값 ms | 최악 ms | 판정 ms | 예산 ms | 결과 |");
    let mut over = Vec::new();
    for l in &lines {
        let ok = l.judged.as_millis() <= l.budget_ms;
        println!(
            "PERF | {} | {:.1} | {:.1} | {:.1} | {} | {} {} |",
            l.name,
            l.median.as_secs_f64() * 1000.0,
            l.worst.as_secs_f64() * 1000.0,
            l.judged.as_secs_f64() * 1000.0,
            l.budget_ms,
            if ok { "통과" } else { "넘음" },
            l.note
        );
        if !ok {
            over.push(l.name);
        }
    }
    assert!(over.is_empty(), "예산을 넘은 항목: {over:?}");
}
