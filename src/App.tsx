import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import "./App.css";

type AppStatus = { version: string; initialized: boolean };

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
          설치 확인용 첫 화면입니다. 다음 단계에서 암호화 저장과 상담 기록 화면이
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
        </dl>
      </section>
    </main>
  );
}

export default App;
