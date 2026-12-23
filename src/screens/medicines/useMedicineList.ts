import { useCallback, useEffect, useState } from "react";
import { api, type Medicine } from "../../api";

/** 약품 목록. 바깥 신호(reloadKey)나 reload로 다시 읽고, 읽을 때마다 onListed로 알린다 (사이드바 유통기한 개수) */
export function useMedicineList(reloadKey: number, onListed?: (list: Medicine[]) => void) {
  const [list, setList] = useState<Medicine[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [n, setN] = useState(0);

  useEffect(() => {
    api
      .medicineList()
      .then((l) => {
        setList(l);
        onListed?.(l);
      })
      .catch(() => setFailed(true));
    // onListed가 새로 만들어졌다고 다시 읽지는 않는다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reloadKey, n]);

  const reload = useCallback(() => setN((k) => k + 1), []);
  return { list, failed, reload };
}
