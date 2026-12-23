import { useCallback, useEffect, useState } from "react";
import { api, type BackupStatus } from "../api";
import { isMenuScreen, type Screen } from "./screens";

/** 백업 알림. 앱을 열 때와 화면을 옮길 때 다시 본다 (하루 넘게 켜 두는 PC도 있다) */
export function useBackupAlert(storageReady: boolean, screen: Screen) {
  const [status, setStatus] = useState<BackupStatus | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);

  // 읽지 못하면 알림만 안 뜬다. 백업 화면은 스스로 오류를 보여 준다
  const reload = useCallback(() => {
    api
      .backupStatus()
      .then(setStatus)
      .catch(() => undefined);
  }, []);
  const watching = storageReady && isMenuScreen(screen);
  useEffect(() => {
    if (watching) reload();
  }, [watching, screen.kind, reload]);

  /** 나중에: 화면에서는 바로 감추고, 저장이 안 되면 다음에 다시 뜬다 */
  const snooze = useCallback(() => {
    setStatus((s) => s && { ...s, due: false });
    void api.backupSnooze().catch(() => undefined);
  }, []);

  return { status, reload, snooze, dialogOpen, setDialogOpen };
}
