import { useRef } from "react";
import type { OpenError } from "./api";
import { FlowArea } from "./app/FlowArea";
import { MenuArea } from "./app/MenuArea";
import { Overlays } from "./app/Overlays";
import { hasSidebar, isMenuScreen, menuOf, type Screen } from "./app/screens";
import { useApp, type AppModel } from "./app/useApp";
import { LeaveContext } from "./components/leave";
import { Sidebar } from "./components/Sidebar";
import { UpdateDialog } from "./components/UpdateDialog";
import { OpenErrorScreen } from "./screens/OpenErrorScreen";

/** 기록이 안 열릴 때: 복원 말고는 다른 화면으로 가지 않는다. 새 버전 기록은 업데이트로 풀리므로 업데이트 창은 띄운다 */
function OpenFailed({ app, error, version }: { app: AppModel; error: OpenError; version: string }) {
  return (
    <>
      <OpenErrorScreen error={error} version={version} onRestore={(path) => app.go({ kind: "restore", path, mode: "broken" })} />
      {app.update && <UpdateDialog info={app.update} onClose={app.closeUpdate} />}
    </>
  );
}

function AppSidebar({ app }: { app: AppModel }) {
  const { screen, sidebar } = app;
  const { near } = app.medicines.expiry;
  return (
    <Sidebar
      current={menuOf(screen)}
      folded={sidebar.folded}
      onToggle={sidebar.toggleFold}
      onGo={app.leave.navigate}
      badges={{
        todos: { count: app.todos.left, label: `오늘 할 일 ${app.todos.left}개` },
        medicines: { count: near, label: `유통기한이 가까운 약품 ${near}가지` },
      }}
      intro={screen.kind === "record" && !!screen.intro && !!app.ready}
    />
  );
}

/** 처음 실행의 00 시작~03 등록은 한 공간: 뒤 빛이 화면을 넘어 이어지고 단계마다 자리를 옮긴다 (styles.css .aura) */
const hasAura = (s: Screen) => s.kind === "start" || (s.kind === "import" && s.first);

function App() {
  const stage = useRef<HTMLDivElement>(null);
  const app = useApp(stage);
  const { screen, status } = app;

  if (app.failed) {
    return (
      <p className="alert" role="alert" style={{ margin: 24 }}>
        앱 내부 명령에 연결하지 못했습니다. 앱을 다시 실행해 주세요.
      </p>
    );
  }
  if (!status || screen.kind === "loading") return null;
  if (status.open_error && screen.kind !== "restore") return <OpenFailed app={app} error={status.open_error} version={status.version} />;

  return (
    <LeaveContext value={app.leave.leaveRef}>
      <div className="frame">
        {hasSidebar(screen) && <AppSidebar app={app} />}
        <div className="stage" ref={stage}>
          {isMenuScreen(screen) ? <MenuArea app={app} status={status} screen={screen} /> : <FlowArea app={app} status={status} screen={screen} />}
          {hasAura(screen) && (
            <div className="aura" aria-hidden="true">
              <span />
              <span />
            </div>
          )}
        </div>
      </div>
      <Overlays app={app} />
    </LeaveContext>
  );
}

export default App;
