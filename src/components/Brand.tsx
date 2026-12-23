import { useLayoutEffect, useRef } from "react";
import { flyLogoInto } from "../screens/onboarding/motion";

/** 심볼 '포대기'. 원본은 design/logo/symbol.svg, 작은 크기용은 symbol-small.svg (틈이 넓음) */
const LARGE = {
  cy: 31,
  r: 21,
  left: "M25.67 51.05A82 82 0 0 0 66.54 105.25A2.4 2.4 0 0 1 65.61 109.75A62 62 0 0 1 36.15 105.23A36 36 0 0 1 21.42 50.11A2.4 2.4 0 0 1 25.67 51.05z",
  right: "M42.65 63.22A47.5 47.5 0 0 0 95.41 50.67A2.4 2.4 0 0 1 99.14 50.86A36 36 0 0 1 86.50 104.00A2.4 2.4 0 0 1 84.72 104.16A74 74 0 0 1 39.63 66.53A2.4 2.4 0 0 1 42.65 63.22z",
};
const SMALL = {
  cy: 28.5,
  r: 22,
  left: "M25.27 51.53A85 85 0 0 0 65.13 105.40A2.4 2.4 0 0 1 64.08 109.87A62 62 0 0 1 36.15 105.23A36 36 0 0 1 21.01 50.66A2.4 2.4 0 0 1 25.27 51.53z",
  right: "M45.88 61.97A50 50 0 0 0 94.94 49.77A2.4 2.4 0 0 1 98.51 50.02A36 36 0 0 1 90.04 101.91A2.4 2.4 0 0 1 88.05 102.22A73 73 0 0 1 43.07 65.37A2.4 2.4 0 0 1 45.88 61.97z",
};

export function Mark(props: { size?: number }) {
  const s = props.size ?? 32;
  const m = s <= 32 ? SMALL : LARGE;
  return (
    <svg aria-hidden="true" width={s} height={s} viewBox="0 0 120 120" fill="none">
      <g transform={m === SMALL ? "translate(0 1.75)" : undefined}>
        <circle cx="60" cy={m.cy} r={m.r} fill="#F0805F" />
        <path d={m.left} fill="#5548A8" />
        <path d={m.right} fill="#5548A8" />
      </g>
    </svg>
  );
}

/** fly: 시작 화면 로고가 날아와 앉는 자리 (온보딩 01) */
export function Wordmark(props: { fly?: boolean }) {
  const ref = useRef<HTMLSpanElement>(null);
  const fly = props.fly;
  useLayoutEffect(() => {
    if (fly) flyLogoInto(ref.current?.querySelector("svg") ?? null);
  }, [fly]);
  return (
    <span className={`wordmark ${fly ? "flown" : ""}`} ref={ref}>
      <Mark />
      <span className="wm-name">보듬일지</span>
    </span>
  );
}

export function Kbd(props: { children: string; light?: boolean }) {
  return <span className={props.light ? "k light" : "k"}>{props.children}</span>;
}

export const PENCIL = (
  <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d="M4 20h4L19 9l-4-4L4 16z" />
    <path d="M13.5 6.5l4 4" />
  </svg>
);

export const CHECK = (
  <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
    <path d="M5 12.5l4.5 4.5L19 7.5" />
  </svg>
);
