import { useEffect, useMemo, useRef } from "react";
import { confettiPieces, reducedMotion, useCountUp } from "./motion";

/** 체크 둘레에서 이름이 떠오르는 자리 (체크 가운데 기준 px). 앞 몇 개만 써도 고르게: 왼쪽, 오른쪽, 위, ... */
const NAME_AT = [
  [-156, -34],
  [152, -62],
  [-8, -118],
  [128, 14],
  [-196, 46],
  [206, 56],
];

/**
 * 04 준비 완료 (UI 시안 S5Ready): 연보라 원이 튀어나오고 체크가 그려지며 "준비됐어요", 가운데서 색종이가 터진다.
 * 명부를 올렸으면 등록한 학생 수가 세어 올라가고, 명부 속 이름 몇 개가 체크 둘레에서 떠올랐다 사라진다.
 * 1.8초 뒤 막이 걷히며 아래 상담 기록 ①이 올라온다. 막은 누름을 가로막지 않는다.
 */
export function Ready(props: { count: number; names: string[]; onDone: () => void }) {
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
        <span className="ready-mark">
          {props.names.map((n, i) => (
            <span
              key={i}
              className="chip2"
              style={{ left: `calc(50% + ${NAME_AT[i][0]}px)`, top: `calc(50% + ${NAME_AT[i][1]}px)`, animationDelay: `${0.45 + i * 0.07}s` }}
            >
              {n}
            </span>
          ))}
          <svg width="96" height="96" viewBox="0 0 96 96">
            <circle className="ready-disc" cx="48" cy="48" r="44" fill="#EEECF8" />
            <circle className="ready-ring" cx="48" cy="48" r="44" fill="none" stroke="#C9C2F0" strokeWidth="2" />
            <path className="ready-tick" d="M28 50l13 13 27-29" fill="none" stroke="#5548A8" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </span>
        <span className="ready-title">준비됐어요</span>
        {props.count > 0 && <Joined n={props.count} />}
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

/** 막이 걷히기 전(1.35초)에 다 세도록 0.65초부터 0.6초 동안 */
function Joined(props: { n: number }) {
  const v = useCountUp(props.n, 650, 600);
  return (
    <span className="lead ready-count">
      학생 <b>{v}</b>명이 보듬일지에 들어왔어요
    </span>
  );
}
