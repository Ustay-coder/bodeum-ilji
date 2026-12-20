import { useEffect, useRef, useState } from "react";
import { Kbd, Mark } from "../../components/Brand";
import { LEAVE_MS, reducedMotion, rememberLogo } from "./motion";

const LOCK = (
  <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <rect x="5" y="11" width="14" height="10" rx="2" />
    <path d="M8 11V8a4 4 0 0 1 8 0v3" />
  </svg>
);

/** 00 시작: 처음 실행할 때 한 번 (UI 시안 00) */
export function Start(props: { onStart: () => void; onRestore: () => void }) {
  const [leaving, setLeaving] = useState(false);
  const logo = useRef<HTMLSpanElement>(null);
  // 시작하기: 글자는 위로 흩어지고, 로고는 다음 화면 왼쪽 위 워드마크 자리로 날아간다
  const go = () => {
    if (leaving) return;
    if (reducedMotion()) return props.onStart();
    rememberLogo(logo.current?.querySelector("svg") ?? null);
    setLeaving(true);
    window.setTimeout(props.onStart, LEAVE_MS + 60);
  };
  const start = useRef(go);
  start.current = go;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // 버튼에 초점이 있으면 버튼이 직접 처리한다(두 번 넘어가지 않게)
      if (e.key !== "Enter" || e.target instanceof HTMLButtonElement) return;
      e.preventDefault();
      start.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <main className={`start ${leaving ? "leaving" : ""}`}>
      <div className="start-glow" aria-hidden="true">
        <span />
        <span />
      </div>
      <div className="start-in">
        <span className="start-logo" ref={logo}>
          <Mark size={112} />
        </span>
        <h1 className="start-name">보듬일지</h1>
        <p className="lead">학생 한 명 한 명의 이야기를, 이 PC 안에 안전하게.</p>
        <button type="button" className="b1 start-go" onClick={go} autoFocus>
          시작하기 <Kbd light>Enter</Kbd>
        </button>
      </div>
      {/* 전에 쓰던 PC의 백업 파일로 시작 (FR-F, 시안 RestoreStart) */}
      <button type="button" className="start-restore" onClick={props.onRestore}>
        백업 파일이 있나요? <u>복원하기</u>
      </button>
      <ul className="start-notes">
        <li>{LOCK} 기록은 이 PC에만 암호화해 저장</li>
        <li>인터넷 없이 동작</li>
        <li>준비는 1분이면 끝</li>
      </ul>
    </main>
  );
}
