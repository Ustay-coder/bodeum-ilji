import { useLayoutEffect, useRef } from "react";
import { flyLogoInto } from "../screens/onboarding/motion";

/** 워드마크 (로고는 임시) */
export function Mark(props: { size?: number }) {
  const s = props.size ?? 28;
  return (
    <svg aria-hidden="true" width={s} height={s} viewBox="0 0 120 120" fill="none">
      <rect x="4" y="4" width="112" height="112" rx="32" fill="#5548A8" />
      <path d="M32 70 C32 92 88 92 88 70" stroke="#FFFFFF" strokeWidth="9" strokeLinecap="round" />
      <path d="M40 58 C40 76 80 76 80 58" stroke="#C9C2F0" strokeWidth="8" strokeLinecap="round" />
      <circle cx="60" cy="44" r="12" fill="#FFFFFF" />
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
