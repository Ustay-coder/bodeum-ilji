import type { ReactNode } from "react";

/** 사이드바 없는 한 화면 한 기능 레이아웃 (상담 기록, 명부 가져오기). */
export function FocusLayout(props: { name: string; code: string; right?: ReactNode; children: ReactNode }) {
  return (
    <div className="focus">
      <header className="topbar">
        <div className="brand">
          <div className="logo" aria-hidden="true">보</div>
          <span className="brand-name">{props.name}</span>
          <span className="brand-code">{props.code}</span>
        </div>
        <div>{props.right}</div>
      </header>
      <main className="focus-body">{props.children}</main>
    </div>
  );
}
