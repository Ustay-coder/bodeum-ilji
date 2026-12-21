// 상담 기록 몰입 모션 (12-20 김지안 "100배 더 몰입감"). 하루에 여러 건 쓰니 무엇도 기다리게 하지 않는다:
// 새 단계는 바로 뜨고 커서도 바로 간다. 나가는 모습·날아가는 이름은 누를 수 없는 복사본이 맡는다.
// 움직임 줄이기를 켠 PC에서는 복사본을 만들지 않는다 (새 단계는 투명도로만 들어옴).
import { reducedMotion } from "../onboarding/motion";

const EASE = "cubic-bezier(.3,.7,.2,1)";

/** 단계를 옮기기 직전 모습 */
export type Leaving = {
  /** 나가는 본문 복사본과 그 자리 */
  main: HTMLElement;
  at: DOMRect;
  scroll: number;
  /** 들어오던 중에 넘겼으면 그 자리·투명도에서 나간다 */
  transform: string;
  opacity: string;
  back: boolean;
  /** ① → ②: 학생 id → 고른 자리 (① 칩이면 칩, 아니면 누른 줄의 이름 글자) */
  students: Map<number, { at: DOMRect; text: boolean }>;
  /** ②·⑤에서 앞으로: 고른 타일 이름과 그 자리. 방금 채운 스테퍼 점(dot)으로 들어간다 */
  picks: { label: string; at: DOMRect }[];
  dot: number;
};

/** pickSteps: 고른 타일이 스테퍼 점으로 날아가는 단계 (상담 기록 ②⑤, 응급 후송 ④) */
export function snapshot(root: HTMLElement | null, from: number, to: number, pickSteps: number[] = [1, 4]): Leaving | null {
  const main = root?.querySelector<HTMLElement>(".rec-main:not(.rec-ghost)");
  const col = main?.querySelector<HTMLElement>(".rec-col");
  if (!main || !col || reducedMotion()) return null;
  const students = new Map<number, { at: DOMRect; text: boolean }>();
  if (from === 0 && to === 1) {
    for (const el of col.querySelectorAll<HTMLElement>("[data-sid]")) {
      const id = Number(el.dataset.sid);
      const chip = el.classList.contains("chip2");
      if (chip || !students.has(id)) students.set(id, { at: (chip ? el : (el.querySelector(".nm") ?? el)).getBoundingClientRect(), text: !chip });
    }
  }
  const picks =
    pickSteps.includes(from) && to > from
      ? [...col.querySelectorAll('.tile[aria-pressed="true"] > span:not(.no):not(.tick)')].map((el) => ({
          label: el.textContent ?? "",
          at: el.getBoundingClientRect(),
        }))
      : [];
  const cs = getComputedStyle(col);
  return {
    main: main.cloneNode(true) as HTMLElement,
    at: main.getBoundingClientRect(),
    scroll: main.scrollTop,
    transform: cs.transform,
    opacity: cs.opacity,
    back: to < from,
    students,
    picks,
    dot: from,
  };
}

/** 새 단계가 그려진 직후(그리기 전) 한 번 */
export function play(root: HTMLElement, l: Leaving) {
  leave(root, l);
  if (l.students.size) flyStudents(root, l.students);
  if (l.picks.length) flyPicks(root, l.picks, l.dot);
}

/** 나가는 단계: 같은 자리 복사본이 0.2초 동안 24px 밀려나며 사라진다 */
function leave(root: HTMLElement, l: Leaving) {
  const g = l.main;
  g.classList.add("rec-ghost");
  g.inert = true;
  g.setAttribute("aria-hidden", "true");
  g.querySelectorAll("[id]").forEach((e) => e.removeAttribute("id"));
  Object.assign(g.style, { left: `${l.at.left}px`, top: `${l.at.top}px`, width: `${l.at.width}px`, height: `${l.at.height}px` });
  // 빠르게 넘기면 앞 복사본은 바로 치운다
  root.querySelectorAll(".rec-ghost").forEach((e) => e.remove());
  root.append(g);
  g.scrollTop = l.scroll;
  const col = g.querySelector(".rec-col");
  if (!col) {
    g.remove();
    return;
  }
  // 밀려남은 점점 빨리, 흐려짐은 먼저: 새 단계와 겹쳐 보이는 때를 줄인다
  col.animate([{ transform: l.transform }, { transform: `translateX(${l.back ? 24 : -24}px)` }], { duration: 200, easing: "ease-in", fill: "forwards" });
  col.animate([{ opacity: l.opacity }, { opacity: 0 }], { duration: 200, easing: "ease-out", fill: "forwards" }).onfinish = () => g.remove();
}

/** ① → ②: 고른 이름이 ② 학생 칩 자리로 날아가 앉는다. 진짜 칩은 앉을 때까지 숨김 */
function flyStudents(root: HTMLElement, from: Leaving["students"]) {
  const col = root.querySelector<HTMLElement>(".rec-main:not(.rec-ghost) .rec-col");
  if (!col) return;
  // 열은 오른쪽에서 들어오는 중이라, 그 밀림을 빼야 앉을 자리
  const m = new DOMMatrixReadOnly(getComputedStyle(col).transform);
  let k = 0;
  for (const chip of col.querySelectorAll<HTMLElement>(".chips [data-sid]")) {
    const src = from.get(Number(chip.dataset.sid));
    if (!src) continue;
    const r = chip.getBoundingClientRect();
    const left = r.left - m.m41;
    const top = r.top - m.m42;
    const cs = getComputedStyle(chip);
    const inset = src.text ? parseFloat(cs.paddingLeft) + parseFloat(cs.borderLeftWidth) : 0;
    const dx = src.at.left - inset - left;
    const dy = src.at.top + src.at.height / 2 - (top + r.height / 2);
    const fly = chip.cloneNode(true) as HTMLElement;
    fly.classList.add("rec-fly");
    fly.setAttribute("aria-hidden", "true");
    Object.assign(fly.style, { left: `${left}px`, top: `${top}px` });
    root.append(fly);
    chip.style.visibility = "hidden";
    fly.animate(
      [
        { transform: `translate(${dx}px, ${dy}px)`, boxShadow: "0 0 0 rgba(32,35,45,0)" },
        { boxShadow: "0 8px 20px rgba(32,35,45,.14)", offset: 0.5 },
        { transform: "none", boxShadow: "0 0 0 rgba(32,35,45,0)" },
      ],
      { duration: 420, delay: k++ * 30, easing: EASE, fill: "backwards" },
    ).onfinish = () => {
      chip.style.visibility = "";
      fly.remove();
    };
  }
}

/** ②⑤ → 앞으로: 고른 답이 작은 칩이 되어 방금 채운 스테퍼 점으로 줄어들며 들어간다 */
function flyPicks(root: HTMLElement, picks: Leaving["picks"], dotIndex: number) {
  const dot = root.querySelectorAll(".stp > li:not(.ln)")[dotIndex]?.querySelector<HTMLElement>(".dot2");
  if (!dot) return;
  const d = settledRect(dot);
  const cx = d.left + d.width / 2;
  const cy = d.top + d.height / 2;
  picks.forEach((p, k) => {
    const el = document.createElement("span");
    el.className = "rec-pick";
    el.setAttribute("aria-hidden", "true");
    el.textContent = p.label;
    root.append(el);
    const cs = getComputedStyle(el);
    const left = p.at.left - parseFloat(cs.paddingLeft) - parseFloat(cs.borderLeftWidth);
    const top = p.at.top + p.at.height / 2 - el.offsetHeight / 2;
    Object.assign(el.style, { left: `${left}px`, top: `${top}px` });
    const dx = cx - (left + el.offsetWidth / 2);
    const dy = cy - (top + el.offsetHeight / 2);
    // 거의 다 갈 때까지는 글자가 읽히고, 점에 닿으며 줄어든다
    el.animate(
      [
        { transform: "none", opacity: 1 },
        { transform: `translate(${dx * 0.8}px, ${dy * 0.8}px) scale(.85)`, opacity: 1, offset: 0.7 },
        { transform: `translate(${dx}px, ${dy}px) scale(.2)`, opacity: 0 },
      ],
      { duration: 450, delay: k * 30, easing: "cubic-bezier(.55,0,.25,1)", fill: "backwards" },
    ).onfinish = () => el.remove();
  });
  // 답이 닿을 때 점이 한 번 받아 준다
  dot.animate([{ transform: "none" }, { transform: "scale(1.2)" }, { transform: "none" }], { duration: 240, delay: 380, easing: "ease-out" });
}

/** 현재 단계 알약이 다 펴진 뒤 자리. 펴지는 동안 선이 줄어 점이 옮겨 간다 */
function settledRect(el: Element): DOMRect {
  const anims = (el.closest(".stp")?.getAnimations({ subtree: true }) ?? []).filter((a) => {
    const end = a.effect?.getComputedTiming().endTime;
    return typeof end === "number" && Number.isFinite(end);
  });
  const now = anims.map((a) => a.currentTime);
  for (const a of anims) a.currentTime = a.effect?.getComputedTiming().endTime ?? null;
  const r = el.getBoundingClientRect();
  anims.forEach((a, i) => (a.currentTime = now[i]));
  return r;
}
