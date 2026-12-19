//! 한글 이름의 초성 열 만들기 (Tech Spec T9). 예: "김하늘" → "ㄱㅎㄴ"

const INITIALS: [char; 19] = [
    'ㄱ', 'ㄲ', 'ㄴ', 'ㄷ', 'ㄸ', 'ㄹ', 'ㅁ', 'ㅂ', 'ㅃ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅉ', 'ㅊ', 'ㅋ',
    'ㅌ', 'ㅍ', 'ㅎ',
];

/// 완성형 한글은 초성으로, 그 밖의 글자는 소문자로 바꾸고 공백은 뺀다.
pub fn chosung(name: &str) -> String {
    name.chars()
        .filter(|c| !c.is_whitespace())
        .map(|c| {
            let code = c as u32;
            if (0xAC00..=0xD7A3).contains(&code) {
                INITIALS[((code - 0xAC00) / 588) as usize]
            } else {
                c.to_lowercase().next().unwrap_or(c)
            }
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn turns_syllables_into_initials() {
        assert_eq!(chosung("김하늘"), "ㄱㅎㄴ");
        assert_eq!(chosung("남궁 현"), "ㄴㄱㅎ");
        assert_eq!(chosung("쌍둥이"), "ㅆㄷㅇ");
        assert_eq!(chosung("Kim"), "kim");
    }
}
