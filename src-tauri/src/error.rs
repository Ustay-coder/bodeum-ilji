//! 화면으로 보내는 오류 코드 (Tech Spec G 오류 코드).
//!
//! 오류에는 코드만 담는다. 학생 이름·상담 내용·파일 경로·키는 넣지 않는다 (T15).

use serde::Serialize;

/// 암호화 저장소를 열 때 생길 수 있는 오류.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, thiserror::Error)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum OpenError {
    /// DPAPI로 키를 풀지 못함: 다른 Windows 계정이나 다른 PC에서 만든 기록 (AC-03)
    #[error("다른 Windows 계정에서 만든 기록")]
    DbOtherAccount,
    /// 기록 파일은 있는데 키 파일이 없음. 새로 만들지 않고 멈춘다 (Tech Spec E)
    #[error("키 파일 없음")]
    KeyMissing,
    /// 키 파일은 있는데 기록 파일이 없음. 새로 만들지 않고 멈춘다
    #[error("기록 파일 없음")]
    DbMissing,
    /// 키가 맞지 않거나 파일이 손상됨
    #[error("기록 파일을 열 수 없음")]
    DbUnreadable,
    /// 이 앱보다 새 버전 앱이 만든 DB. 건드리지 않고 멈춘다 (T16)
    #[error("더 새 버전의 기록")]
    DbNewerVersion,
    /// 디스크·폴더에 쓰거나 읽지 못함
    #[error("저장 공간 오류")]
    Storage,
    /// DPAPI가 없는 운영체제 (개발용 Linux·macOS)
    #[error("지원하지 않는 운영체제")]
    Unsupported,
}

impl OpenError {
    /// 백업 파일로 되살려 볼 수 있는 상태인지. 새 버전 기록(업데이트하면 열림)과 저장 공간 문제(기록은 멀쩡할 수 있음)는
    /// 복원으로 풀 일이 아니라서 뺀다.
    pub fn restorable(self) -> bool {
        matches!(
            self,
            Self::DbOtherAccount | Self::KeyMissing | Self::DbMissing | Self::DbUnreadable
        )
    }
}
