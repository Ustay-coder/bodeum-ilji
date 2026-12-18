import { useCallback, useEffect, useState } from "react";
import { api, type AppStatus } from "./api";
import { Toast } from "./components/Toast";
import { Import } from "./screens/Import";
import { OpenErrorScreen } from "./screens/OpenErrorScreen";
import { RecordPlaceholder } from "./screens/RecordPlaceholder";
import { Setup } from "./screens/Setup";

type Screen = "loading" | "setup" | "import" | "record";

function App() {
  const [status, setStatus] = useState<AppStatus | null>(null);
  const [screen, setScreen] = useState<Screen>("loading");
  const [failed, setFailed] = useState(false);
  const [toast, setToast] = useState<{ title: string; detail?: string } | null>(null);

  const refresh = useCallback(async () => {
    const s = await api.appStatus();
    setStatus(s);
    return s;
  }, []);

  useEffect(() => {
    refresh()
      .then((s) => setScreen(s.initialized ? "record" : "setup"))
      .catch(() => setFailed(true));
  }, [refresh]);

  const closeToast = useCallback(() => setToast(null), []);

  if (failed) {
    return <p className="alert" role="alert" style={{ margin: 24 }}>앱 내부 명령에 연결하지 못했습니다. 앱을 다시 실행해 주세요.</p>;
  }
  if (!status || screen === "loading") return null;
  if (status.open_error) return <OpenErrorScreen error={status.open_error} version={status.version} />;

  return (
    <>
      {screen === "setup" && (
        <Setup
          onDone={() => {
            void refresh();
            setScreen("import");
          }}
        />
      )}
      {screen === "import" && (
        <Import
          onRegistered={(n) => {
            void refresh();
            setToast({ title: `학생 ${n}명을 등록했습니다.`, detail: "이제 첫 상담을 기록해 보세요." });
            setScreen("record");
          }}
          onSkip={() => setScreen("record")}
          onClose={() => setScreen("record")}
        />
      )}
      {screen === "record" && (
        <RecordPlaceholder schoolName={status.school_name} onImport={() => setScreen("import")} />
      )}
      {toast && <Toast title={toast.title} detail={toast.detail} onDone={closeToast} />}
    </>
  );
}

export default App;
