import { useCallback, useState, type RefObject } from "react";
import type { AppStatus } from "../api";
import type { NavPage } from "../components/Sidebar";
import { initialLogsView, type LogsView } from "../screens/logs/view";
import { useAppStatus } from "./useAppStatus";
import { useAutoBackup } from "./useAutoBackup";
import { useBackupAlert } from "./useBackupAlert";
import { useLeaveGuard } from "./useLeaveGuard";
import { useMedicines } from "./useMedicines";
import { useNavigation } from "./useNavigation";
import { useOnboarding } from "./useOnboarding";
import { useShortcuts } from "./useShortcuts";
import { useSidebarFold } from "./useSidebarFold";
import { useToast } from "./useToast";
import { useTodos } from "./useTodos";
import { useUpdateCheck } from "./useUpdateCheck";

/** 오른쪽에 연 기록. 고친 직후면 바뀐 칸을 강조한다 */
export type OpenRecord = { id: number; changed?: string[] } | null;

/** 화면을 오가도 남아 있어야 하는 앱 상태를 한데 묶는다. 화면 하나만의 상태는 그 화면이 갖는다 */
export function useApp(stage: RefObject<HTMLElement | null>) {
  const nav = useNavigation();
  const { screen, go, openPage, newRecord } = nav;
  const toasts = useToast();
  const onboarding = useOnboarding(go, toasts.showToastAfter);

  // 첫 실행이면 명부 가져오기부터, 아니면 바로 상담 기록 ① (FR-A03, 시안: 학교 이름 화면 없음)
  const openFirst = useCallback((s: AppStatus) => go(s.initialized ? { kind: "record", n: 0 } : { kind: "start" }), [go]);
  const app = useAppStatus(openFirst);
  const storageReady = app.status?.storage_ready ?? false;

  const [logsView, setLogsView] = useState<LogsView>(initialLogsView);
  const [logsOpen, setLogsOpen] = useState<OpenRecord>(null);
  const [historyOpen, setHistoryOpen] = useState<OpenRecord>(null);

  const openMenu = (to: NavPage) => {
    setLogsOpen(null);
    if (to === "new") newRecord();
    else openPage(to);
  };
  const backup = useBackupAlert(storageReady, screen);
  useAutoBackup(storageReady, backup.reload);
  const leave = useLeaveGuard(openMenu, toasts.showToast);
  useShortcuts(nav, toasts.toast, toasts.closeToast);

  return {
    ...nav,
    ...toasts,
    ...onboarding,
    ...app,
    ...useUpdateCheck(),
    leave,
    sidebar: useSidebarFold(screen, stage),
    backup,
    medicines: useMedicines(storageReady, screen),
    todos: useTodos(storageReady, screen, toasts.showToast),
    logs: { view: logsView, setView: setLogsView, open: logsOpen, setOpen: setLogsOpen },
    history: { open: historyOpen, setOpen: setHistoryOpen },
  };
}

export type AppModel = ReturnType<typeof useApp>;
/** 화면 조각이 받는 것: 앱 상태, 읽어 온 앱 정보, 지금 화면 */
export type ScreenProps<S> = { app: AppModel; status: AppStatus; screen: S };
