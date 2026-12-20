// 온보딩 몰입 모션 도우미 (시안 "설계 · 화면 전환"). 움직임 줄이기를 켠 PC에서는 투명도만 쓴다.
import { useEffect, useState } from "react";

export function reducedMotion(): boolean {
  return !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}

/** 0에서 목표까지 세어 올라가는 숫자 (delay만큼 늦게) */
export function useCountUp(target: number | null, delay = 0, ms = 900): number {
  const [v, setV] = useState(0);
  useEffect(() => {
    if (target === null) return;
    if (reducedMotion()) {
      setV(target);
      return;
    }
    let raf = 0;
    const t0 = performance.now() + delay;
    const tick = (now: number) => {
      const p = Math.min(1, Math.max(0, (now - t0) / ms));
      setV(Math.round(target * (1 - Math.pow(1 - p, 3))));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, delay, ms]);
  // 움직임 줄이기면 그리는 첫 프레임부터 목표 값
  return target !== null && reducedMotion() ? target : v;
}

/** 00 시작 → 01 명부: 시작 화면의 큰 로고 자리를 적어 두면 다음 화면 워드마크 로고가 거기서 날아와 앉는다 */
let flyFrom: DOMRect | null = null;

export function rememberLogo(el: Element | null) {
  flyFrom = el ? el.getBoundingClientRect() : null;
}

export function flyLogoInto(el: Element | null) {
  const from = flyFrom;
  flyFrom = null;
  if (!el || !from || reducedMotion()) return;
  const to = el.getBoundingClientRect();
  if (!to.width) return;
  const s = from.width / to.width;
  const dx = from.left - to.left;
  const dy = from.top - to.top;
  el.animate(
    [
      { transform: `translate(${dx}px, ${dy}px) scale(${s})`, transformOrigin: "0 0" },
      { transform: "translate(0, 0) scale(1)", transformOrigin: "0 0" },
    ],
    { duration: 700, easing: "cubic-bezier(.65,0,.2,1)", fill: "backwards" },
  );
}

/** 단계 사이 나가는 시간(시안: 나감 0.2초 + 0.06초 간격) */
export const LEAVE_MS = 200;

/** 색종이 조각 (04 준비 완료). 매번 같은 모양이 나오도록 고정 씨앗 */
export type Piece = { w: number; h: number; round: boolean; color: string; ux: number; uy: number; ur: number; dx: number; dy: number; dr: number; dur: number; delay: number };

const COLORS = ["#5548A8", "#C9C2F0", "#F28B82", "#F2B84B", "#6CC3A0", "#8FB8F2"];

export function confettiPieces(n = 56): Piece[] {
  let seed = 7;
  const rnd = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  return Array.from({ length: n }, () => {
    const shape = rnd();
    const ang = -Math.PI / 2 + (rnd() - 0.5) * Math.PI * 1.15;
    const pow = 150 + rnd() * 230;
    const ux = Math.cos(ang) * pow;
    const uy = Math.sin(ang) * pow;
    const ur = (rnd() - 0.5) * 360;
    return {
      w: shape < 0.35 ? 10 : shape < 0.7 ? 6 : 8,
      h: shape < 0.35 ? 10 : shape < 0.7 ? 16 : 14,
      round: shape < 0.35,
      color: COLORS[Math.floor(rnd() * COLORS.length)],
      ux,
      uy,
      ur,
      // 떨어지는 끝자리: 위로 튄 뒤 아래로, 바깥으로 조금 더
      dx: ux * 1.35,
      dy: 360 + rnd() * 140,
      dr: ur * 3,
      dur: 2 + rnd() * 0.8,
      delay: 0.4 + rnd() * 0.18,
    };
  });
}
