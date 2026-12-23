// 약품 현황 표에 무엇을 보여 줄지: 보기 묶음, 검색, 쪽
import { expiringSoon, ymd, type Medicine } from "../../api";

/** 전체 · 다 쓴 약품 · 유통기한 임박 */
export type MedView = "all" | "out" | "soon";

export const PAGE_SIZE = 10;

const isOut = (m: Medicine) => m.on_hand === 0;
const squash = (s: string) => s.replace(/\s+/g, "");

/** 이름·비고에 찾는 말이 든 약품. 유통기한 임박은 날짜가 가까운 것부터, 나머지는 받은 순서대로 */
export function pickMedicines(list: Medicine[], by: { view: MedView; query: string; expiryDays: number }, today = ymd()): Medicine[] {
  const word = squash(by.query);
  const found = list.filter((m) => squash(`${m.name}${m.memo}`).includes(word));
  if (by.view === "out") return found.filter(isOut);
  if (by.view === "all") return found;
  return found.filter((m) => expiringSoon(m, by.expiryDays, today)).sort((a, b) => (a.expires_on ?? "").localeCompare(b.expires_on ?? ""));
}

/** 보기 묶음에 적는 수. 검색과 상관없이 전체 목록에서 센다 */
export const countViews = (list: Medicine[], expiryDays: number, today = ymd()): Record<MedView, number> => ({
  all: list.length,
  out: list.filter(isOut).length,
  soon: list.filter((m) => expiringSoon(m, expiryDays, today)).length,
});

export const pageCount = (total: number) => Math.max(1, Math.ceil(total / PAGE_SIZE));

export const GAP = -1;
/** 1 2 3 … 9 처럼 쪽 번호 (0부터, GAP은 줄임표) */
export function pageNums(cur: number, pages: number): number[] {
  if (pages <= 7) return Array.from({ length: pages }, (_, i) => i);
  const near = [0, cur - 1, cur, cur + 1, pages - 1].filter((p) => p >= 0 && p < pages);
  const kept = [...new Set(near)].sort((a, b) => a - b);
  return kept.flatMap((p, i) => (i > 0 && p - kept[i - 1] > 1 ? [GAP, p] : [p]));
}
