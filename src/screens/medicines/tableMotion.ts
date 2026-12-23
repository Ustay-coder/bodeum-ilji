// 약품 현황 표의 움직임. 결과는 이미 그려졌고 움직임만 얹는다. 보이는 한 쪽(10줄)만 본다
import type { MedicineInput } from "../../api";
import { fillGauges, flashCells, landRow, slideRows } from "../listMotion";
import { reducedMotion } from "../onboarding/motion";

export const ROW = ".mrow[data-id]";
const GAUGE = ".gauge i";

/** 고친 칸을 찾는 자리 */
const CELL: Record<keyof MedicineInput, string> = { name: ".c-name", unit: ".c-unit", purchased: ".c-num.sub", on_hand: ".c-num.have", memo: ".c-memo", expires_on: ".c-exp" };
export const MEDICINE_FIELDS = Object.keys(CELL) as (keyof MedicineInput)[];

/** 다시 읽은 목록에서 보여 주고 빛낼 줄: 저장한 약품 하나(changed는 고친 칸, 새로 넣었으면 null) 또는 엑셀로 가져온 약품들 */
export type Landing = { ids: number[]; changed: (keyof MedicineInput)[] | null };

export const idOf = (row: HTMLElement) => Number(row.dataset.id);

/** 처음 열 때: 재고 막대가 0에서 차고, 유통기한 꼬리표가 막대가 찬 뒤 차례로 톡 나타난다 (알림 줄에서 왔으면 눈이 바로 간다) */
export function openTable(root: HTMLElement) {
  fillGauges(root.querySelectorAll<HTMLElement>(GAUGE));
  if (reducedMotion()) return;
  root.querySelectorAll<HTMLElement>(".dday").forEach((el, i) =>
    el.animate([{ transform: "scale(.6)", opacity: 0 }, { transform: "scale(1.08)", opacity: 1, offset: 0.6 }, { transform: "none" }], {
      duration: 300,
      delay: 220 + Math.min(i, 9) * 40,
      easing: "cubic-bezier(.3,.7,.2,1)",
      fill: "backwards",
    }),
  );
}

/** 쪽을 넘길 때: 넘긴 쪽에서 줄이 들어오고 막대가 찬다. 따로 내려앉을 줄(landing)은 빼고 */
export function turnPage(root: HTMLElement, rows: HTMLElement[], landing: HTMLElement[], forward: boolean) {
  slideRows(
    rows.filter((el) => !landing.includes(el)),
    forward ? 24 : -24,
  );
  fillGauges(root.querySelectorAll<HTMLElement>(GAUGE));
}

export function scrollToRow(row: HTMLElement) {
  const r = row.getBoundingClientRect();
  if (r.top < 0 || r.bottom > window.innerHeight) row.scrollIntoView({ block: "nearest" });
}

/** 제자리에서 고친 줄: 바뀐 칸만 빛나고 숫자는 옛 값에서 세어 간다(Count). 바뀐 게 없으면 줄이 빛만 */
export function flashChanged(row: HTMLElement, changed: (keyof MedicineInput)[]) {
  if (changed.length) flashCells(changed.map((f) => row.querySelector<HTMLElement>(CELL[f])).filter((x) => x !== null));
  else landRow(row, 0, false);
}

/** 새 줄·자리를 옮긴 줄·가져온 줄: 내려앉으며 빛난다 (여러 줄이면 0.03초 간격, 10번째부터는 함께) */
export function landRows(rows: HTMLElement[], withGauges: boolean) {
  rows.forEach((el, i) => {
    landRow(el, Math.min(i, 9) * 30);
    if (withGauges) fillGauges(el.querySelectorAll<HTMLElement>(GAUGE));
  });
}
