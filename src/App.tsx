import { useCallback, useEffect, useState } from "react";
import { api, type AppStatus } from "./api";
import { Kbd } from "./components/Brand";
import { Shell, type Page } from "./components/Shell";
import { Import } from "./screens/Import";
import { Logs } from "./screens/Logs";
import { OpenErrorScreen } from "./screens/OpenErrorScreen";
import { RecordFlow } from "./screens/record/Record";
import { Settings } from "./screens/Settings";
import { Start } from "./screens/onboarding/Start";

type Screen = { kind: "loading" } | { kind: "start" } | { kind: "import"; first: boolean } | { kind: "record"; n: number } | { kind: Page };
type ToastMsg = { title: string; detail?: React.ReactNode; ms: number };

function App() {
  const [status, setStatus] = useState<AppStatus | null>(null);
  const [screen, setScreen] = useState<Screen>({ kind: "loading" });
  const [failed, setFailed] = useState(false);
  const [toast, setToast] = useState<ToastMsg | null>(null);
  const [highlight, setHighlight] = useState<number[]>([]);
  const [recordSeq, setRecordSeq] = useState(0);

  useEffect(() => {
    api
      .appStatus()
      .then((s) => {
        setStatus(s);
        // 첫 실행이면 명부 가져오기부터, 아니면 바로 상담 기록 ① (FR-A03, 시안: 학교 이름 화면 없음)
        setScreen(s.initialized ? { kind: "record", n: 0 } : { kind: "start" });
      })
      .catch(() => setFailed(true));
  }, []);

  const newRecord = useCallback(() => {
    setRecordSeq((n) => n + 1);
    setScreen((s) => ({ kind: "record", n: s.kind === "record" ? s.n + 1 : recordSeq + 1 }));
  }, [recordSeq]);

  // Ctrl+N 새 상담 (FR-G01). 상담 기록 중에는 무시한다
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey && (e.key === "n" || e.key === "N")) {
        e.preventDefault();
        if (screen.kind === "logs" || screen.kind === "settings") newRecord();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [screen.kind, newRecord]);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), toast.ms);
    return () => window.clearTimeout(t);
  }, [toast]);

  if (failed) {
    return <p className="alert" role="alert" style={{ margin: 24 }}>앱 내부 명령에 연결하지 못했습니다. 앱을 다시 실행해 주세요.</p>;
  }
  if (!status || screen.kind === "loading") return null;
  if (status.open_error) return <OpenErrorScreen error={status.open_error} version={status.version} />;

  return (
    <>
      {screen.kind === "start" && <Start onStart={() => setScreen({ kind: "import", first: true })} />}
      {screen.kind === "import" && (
        <Import
          first={screen.first}
          onBack={() => setScreen({ kind: "start" })}
          onRegistered={(n) => {
            setToast({ title: `학생 ${n}명을 등록했어요`, detail: "이제 첫 상담을 기록해 보세요", ms: 4000 });
            setScreen({ kind: "record", n: 0 });
          }}
          onSkip={() => {
            void api.onboardingDone().catch(() => undefined);
            setScreen({ kind: "record", n: 0 });
          }}
          onClose={() => setScreen(screen.first ? { kind: "record", n: 0 } : { kind: "settings" })}
        />
      )}
      {screen.kind === "record" && (
        <RecordFlow
          key={screen.n}
          onSaved={(s) => {
            setHighlight(s.recordIds);
            const who = s.names.length > 1 ? `${s.names[0]} 외 ${s.names.length - 1}명` : s.names[0];
            setToast({
              title: `${who} 학생 상담을 저장했어요`,
              detail: (
                <>
                  다음 상담은 <Kbd light>Ctrl+N</Kbd>
                </>
              ),
              ms: 3000,
            });
            setScreen({ kind: "logs" });
          }}
          onLogs={() => {
            setHighlight([]);
            setScreen({ kind: "logs" });
          }}
          onSettings={() => setScreen({ kind: "settings" })}
        />
      )}
      {(screen.kind === "logs" || screen.kind === "settings") && (
        <Shell
          page={screen.kind}
          onPage={(p) => {
            setHighlight([]);
            setScreen({ kind: p });
          }}
          onNew={newRecord}
        >
          {screen.kind === "logs" ? (
            <Logs highlight={highlight} />
          ) : (
            <Settings onImport={() => setScreen({ kind: "import", first: false })} />
          )}
        </Shell>
      )}
      {toast && (
        <div className="toast2" role="status">
          <svg aria-hidden="true" width="28" height="28" viewBox="0 0 28 28">
            <circle cx="14" cy="14" r="14" fill="#5548A8" />
            <path d="M8 14.5l4 4 8-9" fill="none" stroke="#FFFFFF" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <span style={{ display: "flex", flexDirection: "column", gap: 2 }}>
            <span className="t1">{toast.title}</span>
            {toast.detail && <span className="t2">{toast.detail}</span>}
          </span>
        </div>
      )}
    </>
  );
}

export default App;
