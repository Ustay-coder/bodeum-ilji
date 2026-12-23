import { useCallback, useEffect, useState } from "react";
import { api, currentSchoolYear, type RosterRow, type YearCount } from "../../api";

/** 고른 학년도의 명부. inactive면 재학생 대신 전출·졸업한 학생 */
export function useRoster(initialYear: number | undefined) {
  const [years, setYears] = useState<YearCount[] | null>(null);
  const [year, setYear] = useState(initialYear ?? currentSchoolYear());
  const [inactive, setInactive] = useState(false);
  const [rows, setRows] = useState<RosterRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    api
      .schoolYears()
      .then((ys) => {
        setYears(ys);
        // 이번 학년도 명부가 없으면 가장 최근 학년도
        setYear((y) => (ys.length && !ys.some((x) => x.school_year === y) ? ys[0].school_year : y));
      })
      .catch(() => setFailed(true));
  }, [reloadKey]);

  useEffect(() => {
    let live = true;
    api
      .studentRoster(year, inactive)
      .then((r) => live && setRows(r))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [year, inactive, reloadKey]);

  const reload = useCallback(() => setReloadKey((n) => n + 1), []);
  return { years, year, setYear, inactive, setInactive, rows, failed, reload };
}
