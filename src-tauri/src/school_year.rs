//! 학년도 계산. 3월 1일에 새 학년도가 시작한다 (Tech Spec L, 2026-12-18 확정).

/// 날짜(연, 월)가 속한 학년도. 1·2월은 전년도 학년도다.
pub fn school_year_of(year: i32, month: u32) -> i32 {
    if month >= 3 { year } else { year - 1 }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn new_school_year_starts_in_march() {
        assert_eq!(school_year_of(2026, 12), 2026);
        assert_eq!(school_year_of(2027, 2), 2026);
        assert_eq!(school_year_of(2027, 3), 2027);
        assert_eq!(school_year_of(2027, 1), 2026);
    }
}
