import { useEffect } from "react";
import { api } from "../api";
import { ymd } from "../time";

/** 앱을 켜자마자는 첫 화면을 그리느라 바쁘다. 조금 뒤에 시작한다 */
export const FIRST_CHECK_MS = 5_000;
/** 외장하드를 나중에 꽂거나 앱을 며칠 켜 두어도 저장되도록 다시 본다 */
export const CHECK_EVERY_MS = 10 * 60_000;

/** 자동 백업. 켜져 있는지, 때가 됐는지는 앱 안쪽(auto_backup.rs)이 판단한다. 저장했거나 실패했으면 `onTried`를 부른다 */
export function useAutoBackup(storageReady: boolean, onTried: () => void) {
  useEffect(() => {
    if (!storageReady) return;
    const check = () => {
      api
        .autoBackupRun(ymd(Date.now()))
        .then((saved) => saved && onTried())
        // 실패는 설정 › 자료 백업에 남고, 다음 차례에 다시 해 본다. 기록하는 중에 창을 띄우지 않는다
        .catch(onTried);
    };
    const first = setTimeout(check, FIRST_CHECK_MS);
    const repeat = setInterval(check, CHECK_EVERY_MS);
    return () => {
      clearTimeout(first);
      clearInterval(repeat);
    };
  }, [storageReady, onTried]);
}
