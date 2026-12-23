import { useLayoutEffect, useRef } from "react";
import type { Filter } from "../../api";
import { enterRows, foldAway, foldBack, placeEdge, pulseMarks } from "../listMotion";
import type { Found } from "./useLogSearch";

/** 앞 결과와 견줄 줄 수. 화면에 보이는 줄만 움직이므로 이만큼이면 넉넉하다 */
const COMPARED_ROWS = 200;

/** 일지 줄의 움직임: 새 결과, 지움·되돌림, 고른 줄의 보라 선 */
export function useRowMotion(found: Found | null, openId: number | null) {
  const days = useRef<HTMLDivElement>(null);
  const edge = useRef<HTMLSpanElement>(null);
  /** 마지막에 연 줄. 패널을 닫아도 선이 흐리게 남는다 */
  const lastOpen = useRef<number | null>(null);
  /** 되돌리기로 돌아올 줄 */
  const restored = useRef<number | null>(null);
  /** 앞 결과의 기록 순서와 조건 */
  const shown = useRef<{ ids: number[]; filter: Filter } | null>(null);
  const rowOf = (id: number | null) => (id === null ? null : (days.current?.querySelector<HTMLElement>(`.lr[data-id="${id}"]`) ?? null));

  // 결과가 바뀌면: 조건이 바뀌었으면 자리가 바뀐 줄이 차례로 떠오르고 찾은 말이 한 번 빛난다. 지움·되돌림이면 그 줄만 (접힘은 지울 때)
  useLayoutEffect(() => {
    if (!found) return;
    const before = shown.current;
    const { filter } = found;
    shown.current = { ids: found.r.items.slice(0, COMPARED_ROWS).map((r) => r.id), filter };
    const root = days.current;
    if (!before || !root) return; // 처음 그릴 때는 그대로
    if (before.filter !== filter) {
      enterRows(root, before.ids);
      if (filter.keyword && filter.keyword !== before.filter.keyword) pulseMarks(root);
    } else if (restored.current !== null) {
      foldBack(rowOf(restored.current));
      restored.current = null;
    }
  }, [found]);

  useLayoutEffect(() => {
    if (openId !== null) lastOpen.current = openId;
    if (edge.current) placeEdge(edge.current, rowOf(lastOpen.current), openId !== null);
  }, [openId, found]);

  return {
    days,
    edge,
    /** 이번이 처음 그리는 결과가 아닌가 */
    drawnBefore: shown.current !== null,
    /** 지운 줄이 제자리에서 접힌 뒤 then */
    fold: (id: number, then: () => void) => {
      lastOpen.current = null;
      foldAway(rowOf(id), then);
    },
    /** 다시 읽으면 이 줄이 펴지며 돌아온다 */
    expectBack: (id: number) => {
      restored.current = id;
    },
  };
}
