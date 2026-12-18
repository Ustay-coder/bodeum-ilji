import type { OpenError } from "../api";

// 오류 코드별 화면 문구 (Tech Spec E). 파일 경로·키는 보여주지 않는다.
const TEXT: Record<OpenError, string> = {
  DB_OTHER_ACCOUNT:
    "이 Windows 계정에서 만든 기록이 아니라 열 수 없습니다. 기록을 만든 계정으로 로그인해 주세요.",
  KEY_MISSING: "기록을 여는 열쇠 파일이 없어 열 수 없습니다. 기록은 지우지 않았습니다.",
  DB_MISSING: "기록 파일이 없어 열 수 없습니다. 새로 만들지 않고 멈췄습니다.",
  DB_UNREADABLE: "기록 파일이 손상됐거나 열쇠가 맞지 않아 열 수 없습니다.",
  DB_NEWER_VERSION: "더 새 버전의 보듬일지로 만든 기록이라 열 수 없습니다. 최신 버전을 설치해 주세요.",
  STORAGE: "기록을 저장할 폴더에 쓰지 못했습니다. 디스크 공간을 확인해 주세요.",
  UNSUPPORTED: "이 운영체제에서는 기록을 보호할 수 없습니다. Windows에서 실행해 주세요.",
};

export function OpenErrorScreen(props: { error: OpenError; version: string }) {
  return (
    <div className="focus">
      <main className="focus-body" style={{ justifyContent: "center" }}>
        <section className="card" style={{ maxWidth: 520, width: "100%" }} aria-labelledby="err-title">
          <div className="card-head">
            <h1 id="err-title" className="title">기록을 열 수 없습니다</h1>
          </div>
          <p className="alert" role="alert">{TEXT[props.error]}</p>
          <p className="muted small">보듬일지 {props.version} · 오류 코드 {props.error}</p>
        </section>
      </main>
    </div>
  );
}
