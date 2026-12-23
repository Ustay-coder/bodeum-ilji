import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import type { Medicine } from "../../api";
import { enterRows, foldAway, pulseMarks } from "../listMotion";
import { PAGE_SIZE } from "./list";
import { flashChanged, idOf, landRows, openTable, ROW, scrollToRow, turnPage, type Landing } from "./tableMotion";
import type { MedicineView } from "./useMedicineView";

export type Imported = { created: number; updated: number };

/** 검색을 이만큼 쉬면 찾은 말이 한 번 빛난다 */
const PULSE_PAUSE_MS = 250;

/** 엑셀로 가져온 약품은 한 번에 같은 시각으로 들어간다 (medicines.rs commit) */
function importedLanding(list: Medicine[]): Landing {
  const last = Math.max(...list.map((m) => m.updated_at));
  return { ids: list.filter((m) => m.updated_at === last).map((m) => m.id), changed: null };
}

/** 검색 결과의 움직임. 줄은 바로 떠오르고, 찾은 말은 쉴 때 빛난다 */
function useSearchMotion(table: RefObject<HTMLDivElement | null>) {
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return (root: HTMLElement, before: number[], word: string) => {
    enterRows(root, before, ROW);
    window.clearTimeout(timer.current);
    if (word) timer.current = window.setTimeout(() => table.current && pulseMarks(table.current), PULSE_PAUSE_MS);
  };
}

/** 표가 바뀔 때마다 앞에 그린 것과 견줘 알맞은 움직임을 고른다: 처음 열기, 검색·보기, 쪽 넘기기, 저장한 줄 */
export function useTableMotion(list: Medicine[] | null, medicineView: MedicineView, imported?: Imported | null) {
  const { view, query, shown, rows, cur, setPage } = medicineView;
  const table = useRef<HTMLDivElement>(null);
  const landing = useRef<Landing | null>(null);
  /** 앞에 그린 목록·줄 순서·보기와 검색어·쪽 */
  const drawn = useRef<{ list: Medicine[]; ids: number[]; search: string; cur: number } | null>(null);
  const moveForSearch = useSearchMotion(table);

  // 그린 뒤 화면에 보이기 전에 정한다
  useLayoutEffect(() => {
    const root = table.current;
    if (!list || !root) return;
    const before = drawn.current;
    if (!before && imported && imported.created + imported.updated > 0) landing.current = importedLanding(list);

    // 저장한 줄은 목록을 다시 읽은 뒤에야 제자리에 있다
    const target = before?.list === list ? null : landing.current;
    if (target) {
      // 그 약품이 다른 쪽에 있으면 그 쪽을 연다 (그리기 전에 다시 그림)
      const at = shown.findIndex((m) => target.ids.includes(m.id));
      const page = Math.floor(at / PAGE_SIZE);
      if (at >= 0 && page !== cur) return setPage(page);
      landing.current = null;
    }

    const search = `${query}\u0000${view}`;
    drawn.current = { list, ids: rows.map((m) => m.id), search, cur };
    const all = [...root.querySelectorAll<HTMLElement>(ROW)];
    const mine = all.filter((el) => target?.ids.includes(idOf(el)));
    const searched = before !== null && before.search !== search;
    const paged = !searched && before?.cur !== cur;

    if (!before) openTable(root);
    else if (searched) moveForSearch(root, before.ids, query.trim());
    else if (paged) turnPage(root, all, mine, cur > before.cur);

    if (mine.length === 1) {
      const [row] = mine;
      scrollToRow(row);
      const inPlace = before?.cur === cur && before.ids.indexOf(idOf(row)) === all.indexOf(row);
      if (target?.changed && inPlace) return flashChanged(row, target.changed);
    }
    landRows(mine, !paged);
    // 줄·쪽 수는 목록·검색어·쪽·보기에서 나오므로 이 넷이 바뀔 때만 움직인다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list, query, cur, view]);

  return {
    table,
    /** 이번이 처음 그리는 표가 아닌가 */
    drawnBefore: drawn.current !== null,
    /** 다시 읽은 목록에서 이 줄을 보여 주고 빛낸다 */
    land: (l: Landing) => {
      landing.current = l;
    },
    /** 지운 줄이 제자리에서 접힌 뒤 then */
    fold: (id: number, then: () => void) => foldAway(table.current?.querySelector<HTMLElement>(`.mrow[data-id="${id}"]`), then),
  };
}
