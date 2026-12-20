// 일지 목록·약품 현황 몰입 모션 (12-20 김지안 "100배 더 몰입감"). 매일 훑고 거르는 화면이라 무엇도 기다리게 하지 않는다:
// 결과는 바로 그려지고 움직임은 그 위에만 얹힌다. 화면에 보이는 줄만 움직이고 목록 전체를 도는 일은 없다.
// 움직임 줄이기를 켠 PC에서는 투명도만 쓰고 숫자는 바로 새 값.
import { useEffect, useRef, useState } from "react";
import { reducedMotion } from "./onboarding/motion";

const EASE = "cubic-bezier(.3,.7,.2,1)";

/** 바뀐 숫자를 옛 값에서 새 값으로 0.36초 동안 세어 간다. 처음 그릴 때는 from(기본은 새 값 그대로)에서 */
function useCountTo(target: number, from = target, ms = 360): number {
  const [v, setV] = useState(from);
  const shown = useRef(from);
  useEffect(() => {
    const a = shown.current;
    if (a === target) return;
    if (reducedMotion()) {
      shown.current = target;
      setV(target);
      return;
    }
    let raf = 0;
    const t0 = performance.now();
    const tick = (now: number) => {
      const p = Math.min(1, (now - t0) / ms);
      shown.current = Math.round(a + (target - a) * (1 - Math.pow(1 - p, 3)));
      setV(shown.current);
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, ms]);
  // 움직임 줄이기면 그리는 첫 프레임부터 새 값
  return reducedMotion() ? target : v;
}

/** 세어 가는 숫자 한 칸. 세는 동안 이 칸만 다시 그린다. comma면 1,200처럼 */
export function Count(props: { n: number; from?: number; comma?: boolean }) {
  const v = useCountTo(props.n, props.from);
  return <>{props.comma ? v.toLocaleString() : v}</>;
}

/** 화면 안에 걸친 줄인가 */
function inView(el: Element) {
  const r = el.getBoundingClientRect();
  return r.bottom > 0 && r.top < window.innerHeight;
}

/**
 * 조건이 바뀐 새 결과: 자리가 바뀐 줄이 위에서부터 차례로 떠오른다 (6px, 0.14초, 0.01초 간격, 12번째부터는 함께).
 * 같은 자리에 같은 기록이 있던 줄과 방금 저장한 줄(.new, 따로 내려앉음)은 그대로. 화면 아래로 넘어가면 그만 본다.
 * sel: 줄 (기본 일지 줄, 약품 현황은 .mrow[data-id])
 */
export function enterRows(root: HTMLElement, before: number[], sel = ".lr") {
  const quiet = reducedMotion();
  const rows = root.querySelectorAll<HTMLElement>(sel);
  const bottom = window.innerHeight;
  let k = 0;
  for (let i = 0; i < rows.length; i++) {
    const el = rows[i];
    if (Number(el.dataset.id) === before[i] || el.classList.contains("new")) continue;
    const r = el.getBoundingClientRect();
    if (r.top >= bottom) break;
    if (r.bottom <= 0) continue;
    el.animate(quiet ? [{ opacity: 0 }, { opacity: 1 }] : [{ opacity: 0, transform: "translateY(6px)" }, { opacity: 1, transform: "none" }], {
      duration: 140,
      delay: Math.min(k++, 11) * 10,
      easing: EASE,
      fill: "backwards",
    });
  }
}

/** 새 검색어의 결과가 처음 뜰 때, 보이는 줄의 찾은 말 둘레로 연보라 빛이 한 번 번진다 */
export function pulseMarks(root: HTMLElement) {
  if (reducedMotion()) return;
  const marks = root.querySelectorAll("mark");
  for (let i = 0; i < marks.length; i++) {
    const r = marks[i].getBoundingClientRect();
    if (r.top >= window.innerHeight) break;
    if (r.bottom <= 0) continue;
    marks[i].animate(
      [
        { boxShadow: "0 0 0 0 rgba(238,236,248,1)" },
        { boxShadow: "0 0 0 4px rgba(238,236,248,1)", offset: 0.3 },
        { boxShadow: "0 0 0 4px rgba(238,236,248,0)" },
      ],
      { duration: 700, easing: "ease-out" },
    );
  }
}

/** 쪽을 넘기면 새 쪽의 줄이 넘긴 쪽에서 미끄러져 들어온다 (dx: 다음 쪽 24, 앞 쪽 -24. 0.22초, 0.01초 간격). 나가는 쪽은 바로 바뀐다 */
export function slideRows(rows: Iterable<HTMLElement>, dx: number) {
  const quiet = reducedMotion();
  let k = 0;
  for (const el of rows) {
    if (!inView(el)) continue;
    el.animate(quiet ? [{ opacity: 0 }, { opacity: 1 }] : [{ opacity: 0, transform: `translateX(${dx}px)` }, { opacity: 1, transform: "none" }], {
      duration: 220,
      delay: Math.min(k++, 9) * 10,
      easing: EASE,
      fill: "backwards",
    });
  }
}

/** 재고 막대가 0에서 제 길이까지 찬다 (0.3초, 0.01초 간격이라 0.4초 안에 끝). 움직임 줄이기면 처음부터 제 길이 */
export function fillGauges(fills: Iterable<HTMLElement>) {
  if (reducedMotion()) return;
  let k = 0;
  for (const el of fills) {
    if (!inView(el)) continue;
    el.animate([{ transform: "scaleX(0)" }, { transform: "none" }], { duration: 300, delay: Math.min(k++, 9) * 10, easing: EASE, fill: "backwards" });
  }
}

/** 방금 저장·가져온 줄: 위에서 살짝 내려앉고(0.4초) 연보라 빛이 머물다 가라앉는다 (일지 .lr.new와 같은 모양). drop이 아니면 빛만 */
export function landRow(row: HTMLElement, delay = 0, drop = true) {
  if (!inView(row)) return;
  if (drop)
    row.animate(reducedMotion() ? [{ opacity: 0 }, { opacity: 1 }] : [{ opacity: 0, transform: "translateY(-10px)" }, { opacity: 1, transform: "none" }], {
      duration: 400,
      delay,
      easing: EASE,
      fill: "backwards",
    });
  row.animate([{ backgroundColor: "#EEECF8" }, { backgroundColor: "#EEECF8", offset: 0.6 }, {}], { duration: 2400, delay: delay + 200, easing: "ease-out", fill: "backwards" });
}

/** 고친 칸만 연보라로 한 번 빛난다 (1.6초에 걸쳐 가라앉음). 칸 둘레 4px까지 */
export function flashCells(cells: Iterable<HTMLElement>) {
  for (const el of cells) {
    const ring = `0 0 0 ${Math.max(0, 4 - parseFloat(getComputedStyle(el).paddingTop))}px`;
    el.animate(
      [
        { backgroundColor: "#EEECF8", boxShadow: `${ring} #EEECF8`, borderRadius: "6px" },
        { backgroundColor: "#EEECF8", boxShadow: `${ring} #EEECF8`, borderRadius: "6px", offset: 0.5 },
        { backgroundColor: "rgba(238,236,248,0)", boxShadow: `${ring} rgba(238,236,248,0)`, borderRadius: "6px" },
      ],
      { duration: 1600, easing: "ease-out" },
    );
  }
}

/** 줄 하나, 그 날짜의 마지막 줄이면 날짜 묶음째 */
function blockOf(row: HTMLElement) {
  return row.parentElement?.childElementCount === 1 ? (row.closest("section") ?? row) : row;
}

/** 틈을 두고 늘어선 묶음(날짜 묶음, 백업 알림)이면 이웃과의 틈까지 함께 접는다 */
function gapFold(el: HTMLElement): Keyframe {
  const gap = el.parentElement ? getComputedStyle(el.parentElement).rowGap : "";
  if (!gap.endsWith("px") || gap === "0px") return {};
  return el.nextElementSibling ? { marginBottom: `-${gap}` } : { marginTop: `-${gap}` };
}

const FOLDED: Keyframe = { height: "0px", minHeight: "0px", paddingTop: "0px", paddingBottom: "0px", borderTopWidth: "0px", opacity: 0 };

/** 지운 줄(또는 백업 알림)이 제자리에서 접히며 빠지고(0.22초) 아래가 따라 올라온다. 접히는 동안은 누를 수 없다. 끝나면 then */
export function foldAway(row: HTMLElement | null | undefined, then: () => void) {
  if (!row || !inView(row)) return then();
  const el = blockOf(row);
  el.style.pointerEvents = "none";
  el.style.overflow = "hidden";
  const a = reducedMotion()
    ? el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 150, fill: "forwards" })
    : el.animate([{ height: `${el.offsetHeight}px` }, { ...FOLDED, ...gapFold(el) }], { duration: 220, easing: EASE, fill: "forwards" });
  a.onfinish = then;
}

/** 되돌린 줄이 그 자리에서 펴지며 돌아오고(0.22초), 연보라 빛이 머물다 가라앉는다 */
export function foldBack(row: HTMLElement | null | undefined) {
  if (!row) return;
  const el = blockOf(row);
  // 접히던 중에 되돌렸으면 접힘을 거두고 그 자리에서 다시 편다
  for (const e of [el, row]) {
    e.getAnimations().forEach((x) => x.cancel());
    e.style.pointerEvents = "";
    e.style.overflow = "";
  }
  if (!inView(el)) return;
  if (reducedMotion()) {
    el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, easing: "ease-out" });
  } else {
    el.style.overflow = "hidden";
    el.animate([{ ...FOLDED, ...gapFold(el) }, { height: `${el.offsetHeight}px` }], { duration: 220, easing: EASE }).onfinish = () => {
      el.style.overflow = "";
    };
  }
  row.animate([{ backgroundColor: "#EEECF8" }, { backgroundColor: "#EEECF8", offset: 0.5 }, {}], { duration: 1600, easing: "ease-out" });
}

/**
 * 고른 줄 왼쪽의 보라 선 하나. 다른 줄을 열면 앞 줄 자리에서 0.18초 동안 미끄러져 간다.
 * 패널을 닫으면 그 줄에 흐리게 남아 방금 본 줄을 알려 주고, 다음 줄을 열면 거기서 출발한다.
 * 결과가 바뀌어 줄이 옮겨 가면 미끄러지지 않고 바로 따라간다.
 */
export function placeEdge(edge: HTMLElement, row: HTMLElement | null, strong: boolean) {
  if (!row) {
    edge.style.opacity = "0";
    delete edge.dataset.id;
    return;
  }
  const y = row.offsetTop + 10;
  const from = edge.dataset.id && edge.dataset.id !== row.dataset.id ? edge.dataset.y : undefined;
  edge.style.height = `${row.offsetHeight - 20}px`;
  edge.style.transform = `translateY(${y}px)`;
  edge.style.opacity = strong ? "1" : ".3";
  if (from !== undefined && !reducedMotion()) {
    edge.getAnimations().forEach((x) => x.cancel());
    edge.animate([{ transform: `translateY(${from}px)` }, { transform: `translateY(${y}px)` }], { duration: 180, easing: EASE });
  }
  edge.dataset.id = row.dataset.id;
  edge.dataset.y = String(y);
}

/** 패널을 닫으면 같은 자리 복사본이 0.2초 동안 오른쪽으로 밀려나며 사라진다. 진짜 패널은 바로 없어져 뒤 목록을 곧장 누를 수 있다 */
export function leavePanel(aside: HTMLElement | null, shade: HTMLElement | null) {
  if (!aside) return;
  const scroll = aside.querySelector(".panel-in")?.scrollTop ?? 0;
  const g = aside.cloneNode(true) as HTMLElement;
  const s = shade?.cloneNode(true) as HTMLElement | undefined;
  // 개발 모드의 가짜 언마운트면 패널이 그대로 붙어 있고, 다른 패널로 바로 바뀌었으면 새 패널이 들어온다: 둘 다 복사본을 버린다
  queueMicrotask(() => {
    if (aside.isConnected || document.querySelector(".panel:not(.panel-ghost)")) return;
    clearPanelGhosts();
    for (const e of s ? [s, g] : [g]) {
      e.classList.add("panel-ghost");
      e.inert = true;
      e.setAttribute("aria-hidden", "true");
      e.querySelectorAll("[id]").forEach((x) => x.removeAttribute("id"));
      document.body.append(e);
    }
    g.querySelector(".panel-in")?.scrollTo(0, scroll);
    const quiet = reducedMotion();
    if (s) s.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200, easing: "ease-out", fill: "forwards" }).onfinish = () => s.remove();
    g.animate(quiet ? [{ opacity: 1 }, { opacity: 0 }] : [{ opacity: 1, transform: "none" }, { opacity: 0, transform: "translateX(40px)" }], {
      duration: 200,
      easing: "ease-in",
      fill: "forwards",
    }).onfinish = () => g.remove();
  });
}

/** 새 패널이 열리면 나가던 복사본은 바로 치운다 */
export function clearPanelGhosts() {
  document.querySelectorAll(".panel-ghost").forEach((e) => e.remove());
}
