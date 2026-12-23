import { useCallback, useEffect, useState } from "react";
import { api, type AppStatus } from "../api";

/** 앱 상태(버전, 학교 이름, 기록이 열렸는지). onLoaded는 앱을 켜고 처음 읽었을 때만 불린다 */
export function useAppStatus(onLoaded: (s: AppStatus) => void) {
  const [status, setStatus] = useState<AppStatus | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    api
      .appStatus()
      .then((s) => {
        setStatus(s);
        onLoaded(s);
      })
      .catch(() => setFailed(true));
  }, [onLoaded]);

  /** 다시 읽지 못하면 알던 상태로 계속 쓴다 */
  const refreshStatus = useCallback(() => {
    api
      .appStatus()
      .then(setStatus)
      .catch(() => undefined);
  }, []);
  const setSchoolName = useCallback((name: string | null) => setStatus((s) => s && { ...s, school_name: name }), []);
  /** 기록이 안 열려서 복원한 경우, 상태를 다시 읽기 전에 오류 화면이 비치지 않게 먼저 비운다 */
  const markRestored = useCallback(() => {
    setStatus((s) => s && { ...s, open_error: null, storage_ready: true });
    refreshStatus();
  }, [refreshStatus]);

  return { status, failed, refreshStatus, setSchoolName, markRestored };
}
