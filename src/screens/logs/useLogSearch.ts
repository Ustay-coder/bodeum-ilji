import { useCallback, useEffect, useMemo, useState } from "react";
import { api, type Filter, type SearchResult } from "../../api";
import { filterOf, rangeOf, type LogsView } from "./view";

/** 결과와 그 결과를 부른 조건. 조건이 그대로인데 결과가 바뀌면 지움·되돌림이다 */
export type Found = { r: SearchResult; filter: Filter };

/** 고른 조건으로 찾는다. 조건을 바꾸는 동안에는 앞 결과를 그대로 보여 준다 */
export function useLogSearch(view: LogsView) {
  const [found, setFound] = useState<Found | null>(null);
  const [failed, setFailed] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  const range = rangeOf(view);
  const filter = useMemo(
    () => filterOf(view, range),
    // 기간은 그릴 때마다 새로 만들어지니 값으로 견준다. 탭만 바꿔 같은 기간이면 다시 찾지 않는다
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [range.from, range.to, view.grades, view.classes, view.cats, view.acts, view.keyword],
  );

  useEffect(() => {
    let live = true;
    api
      .recordSearch(filter)
      .then((r) => {
        if (!live) return;
        setFound({ r, filter });
        setFailed(false);
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [filter, reloadKey]);

  const reload = useCallback(() => setReloadKey((n) => n + 1), []);
  return { filter, found, failed, reload };
}
