import { useEffect, useMemo, useRef } from "react";
import { confettiPieces, reducedMotion } from "./motion";

/**
 * 04 준비 완료 (UI 시안 S5Ready): 연보라 원이 튀어나오고 체크가 그려지며 "준비됐어요", 가운데서 색종이가 터진다.
 * 1.8초 뒤 막이 걷히며 아래 상담 기록 ①이 올라온다. 막은 누름을 가로막지 않는다.
 */
export function Ready(props: { onDone: () => void }) {
  const pieces = useMemo(() => (reducedMotion() ? [] : confettiPieces()), []);
  const done = useRef(props.onDone);
  done.current = props.onDone;
  useEffect(() => {
    const t = window.setTimeout(() => done.current(), reducedMotion() ? 1400 : 3400);
    return () => window.clearTimeout(t);
  }, []);

  return (
    <div className="ready" aria-hidden="true">
      <div className="ready-veil">
        <svg width="96" height="96" viewBox="0 0 96 96">
          <circle className="ready-disc" cx="48" cy="48" r="44" fill="#EEECF8" />
          <circle className="ready-ring" cx="48" cy="48" r="44" fill="none" stroke="#C9C2F0" strokeWidth="2" />
          <path className="ready-tick" d="M28 50l13 13 27-29" fill="none" stroke="#5548A8" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <span className="ready-title">준비됐어요</span>
      </div>
      <div className="confetti">
        {pieces.map((p, i) => (
          <span
            key={i}
            style={
              {
                width: p.w,
                height: p.h,
                borderRadius: p.round ? "50%" : 2,
                background: p.color,
                "--ux": `${p.ux}px`,
                "--uy": `${p.uy}px`,
                "--ur": `${p.ur}deg`,
                "--dx": `${p.dx}px`,
                "--dy": `${p.dy}px`,
                "--dr": `${p.dr}deg`,
                animationDuration: `${p.dur}s`,
                animationDelay: `${p.delay}s`,
              } as React.CSSProperties
            }
          />
        ))}
      </div>
    </div>
  );
}
