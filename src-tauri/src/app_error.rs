//! 내부 명령이 화면에 돌려주는 오류 (Tech Spec G 오류 코드).
//!
//! 코드와 항목 이름만 담는다. 학생 이름·상담 내용·파일 경로는 넣지 않는다 (T15).

use serde::Serialize;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, thiserror::Error)]
#[serde(tag = "code", rename_all = "SCREAMING_SNAKE_CASE")]
pub enum AppError {
    /// 입력값이 맞지 않음. field는 항목 이름 (예: "grade")
    #[error("입력값 오류: {field}")]
    Validation { field: &'static str },
    /// 같은 학년도·학년·반·번호 학생이 이미 있음
    #[error("같은 번호 학생 있음")]
    DuplicateStudent { student_id: i64 },
    #[error("찾을 수 없음")]
    NotFound,
    /// 엑셀 파일을 읽지 못함
    #[error("파일을 읽을 수 없음")]
    FileUnreadable,
    /// 열기 암호가 걸린 엑셀 (암호를 풀고 다시 저장해야 함)
    #[error("암호가 걸린 파일")]
    FileEncrypted,
    /// 파일을 저장하지 못함 (엑셀에서 열려 있거나 쓸 수 없는 폴더)
    #[error("파일을 저장할 수 없음")]
    FileUnwritable,
    /// 같은 이름의 분류·조치가 이미 있음
    #[error("같은 이름 있음")]
    DuplicateName,
    /// 가져오기 세션이 없음 (파일을 먼저 올려야 함)
    #[error("가져올 파일 없음")]
    NoImport,
    /// 저장소가 열리지 않음
    #[error("저장소가 열리지 않음")]
    NotReady,
    /// 디스크·DB 쓰기 실패
    #[error("저장 실패")]
    Storage,
}

impl From<rusqlite::Error> for AppError {
    fn from(_: rusqlite::Error) -> Self {
        AppError::Storage
    }
}

pub type AppResult<T> = Result<T, AppError>;
