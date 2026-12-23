import { useMemo, useState } from "react";
import { ymd, type Medicine } from "../../api";
import { PAGE_SIZE, pageCount, pickMedicines, type MedView } from "./list";

export type MedicineView = ReturnType<typeof useMedicineView>;

/** 보기 묶음·검색어·쪽과, 그래서 지금 표에 그릴 줄 */
export function useMedicineView(list: Medicine[] | null, expiryDays: number, initialView: MedView) {
  const [view, setView] = useState(initialView);
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const today = ymd();

  const shown = useMemo(() => pickMedicines(list ?? [], { view, query, expiryDays }, today), [list, view, query, expiryDays, today]);
  const pages = pageCount(shown.length);
  // 지우거나 찾아서 쪽이 줄면 마지막 쪽
  const cur = Math.min(page, pages - 1);

  return {
    view,
    query,
    shown,
    pages,
    cur,
    rows: shown.slice(cur * PAGE_SIZE, (cur + 1) * PAGE_SIZE),
    setPage,
    pickView: (v: MedView) => {
      setView(v);
      setPage(0);
    },
    search: (q: string) => {
      setQuery(q);
      setPage(0);
    },
    clearSearch: () => setQuery(""),
  };
}
