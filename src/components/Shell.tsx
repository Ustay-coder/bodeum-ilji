import type { ReactNode } from "react";
import { Kbd, Wordmark } from "./Brand";

const LIST_ICON = (
  <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <rect x="4" y="4" width="16" height="16" rx="3" />
    <path d="M8 9h8M8 13h8M8 17h5" />
  </svg>
);
const GEAR_ICON = (
  <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="12" cy="12" r="3" />
    <path d="M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M5.6 18.4l1.8-1.8M16.6 7.4l1.8-1.8" />
  </svg>
);

export type Page = "logs" | "settings";

/** 사이드바 화면 틀: 왼쪽 일지 목록 · 아래 설정, 오른쪽 위 새 상담 (시안 v0.5) */
export function Shell(props: { page: Page; onPage: (p: Page) => void; onNew: () => void; children: ReactNode }) {
  return (
    <div className="shell">
      <nav className="side" aria-label="메뉴">
        <Wordmark />
        <button type="button" className="nav" aria-current={props.page === "logs" ? "page" : undefined} onClick={() => props.onPage("logs")}>
          {LIST_ICON}일지 목록
        </button>
        <button
          type="button"
          className="nav bottom"
          aria-current={props.page === "settings" ? "page" : undefined}
          onClick={() => props.onPage("settings")}
        >
          {GEAR_ICON}설정
        </button>
      </nav>
      <div className="content">
        <div className="content-top">
          <button type="button" className="bnew" onClick={props.onNew}>
            <span className="plus" aria-hidden="true">+</span>새 상담 <Kbd light>Ctrl+N</Kbd>
          </button>
        </div>
        <div className="content-in">{props.children}</div>
      </div>
    </div>
  );
}
