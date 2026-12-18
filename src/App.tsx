import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import "./App.css";

type OpenError =
  | "DB_OTHER_ACCOUNT"
  | "KEY_MISSING"
  | "DB_MISSING"
  | "DB_UNREADABLE"
  | "DB_NEWER_VERSION"
  | "STORAGE"
  | "UNSUPPORTED";

type AppStatus = {
  version: string;
  initialized: boolean;
  storage_ready: boolean;
  open_error: OpenError | null;
};

// 오류 코드별 화면 문구 (Tech Spec E). 파일 경로·키는 보여주지 않는다.
const OPEN_ERROR_TEXT: Record<OpenError, string> = {
  DB_OTHER_ACCOUNT:
    "이 Windows 계정에서 만든 기록이 아니라 열 수 없습니다. 기록을 만든 계정으로 로그인해 주세요.",
  KEY_MISSING: "기록을 여는 열쇠 파일이 없어 열 수 없습니다. 기록은 지우지 않았습니다.",
  DB_MISSING: "기록 파일이 없어 열 수 없습니다. 새로 만들지 않고 멈췄습니다.",
  DB_UNREADABLE: "기록 파일이 손상됐거나 열쇠가 맞지 않아 열 수 없습니다.",
  DB_NEWER_VERSION:
    "더 새 버전의 보듬일지로 만든 기록이라 열 수 없습니다. 최신 버전을 설치해 주세요.",
  STORAGE: "기록을 저장할 폴더에 쓰지 못했습니다. 디스크 공간을 확인해 주세요.",
  UNSUPPORTED: "이 운영체제에서는 기록을 보호할 수 없습니다. Windows에서 실행해 주세요.",
};

function App() {
  const [status, setStatus] = useState<AppStatus | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    invoke<AppStatus>("app_status")
      .then(setStatus)
      .catch(() => setFailed(true));
  }, []);

  return (
    <main className="shell">
      <section className="card" aria-labelledby="title">
        <div className="brand">
          <div className="logo" aria-hidden="true">보</div>
          <div>
            <h1 id="title">보듬일지</h1>
            <p className="muted">보건교사 상담일지 · 시제품</p>
          </div>
        </div>
        <p>
          설치·암호화 저장 확인용 첫 화면입니다. 다음 단계에서 상담 기록 화면이
          들어옵니다.
        </p>
        <dl className="facts">
          <div>
            <dt>버전</dt>
            <dd>{status ? status.version : failed ? "확인 실패" : "확인 중"}</dd>
          </div>
          <div>
            <dt>내부 명령 연결</dt>
            <dd>{status ? "정상" : failed ? "실패" : "확인 중"}</dd>
          </div>
          <div>
            <dt>암호화 저장소</dt>
            <dd>{status ? (status.storage_ready ? "정상" : "열지 못함") : "확인 중"}</dd>
          </div>
        </dl>
        {status?.open_error && (
          <p className="alert" role="alert">
            {OPEN_ERROR_TEXT[status.open_error]}
          </p>
        )}
      </section>
    </main>
  );
}

export default App;
