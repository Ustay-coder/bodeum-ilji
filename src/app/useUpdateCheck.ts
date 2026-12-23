import { useCallback, useEffect, useState } from "react";
import { api, type UpdateInfo } from "../api";

/** 켤 때 한 번 새 버전을 확인한다 (인터넷이 안 되면 조용히 넘어간다) */
export function useUpdateCheck() {
  const [update, setUpdate] = useState<UpdateInfo | null>(null);
  useEffect(() => {
    api
      .updateCheck()
      .then((found) => found && setUpdate(found))
      .catch(() => undefined);
  }, []);
  const closeUpdate = useCallback(() => setUpdate(null), []);
  return { update, closeUpdate };
}
