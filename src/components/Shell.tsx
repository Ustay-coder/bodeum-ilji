import type { ReactNode } from "react";
import { Kbd, Wordmark } from "./Brand";

const LIST_ICON = (
  <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <rect x="4" y="4" width="16" height="16" rx="3" />
    <path d="M8 9h8M8 13h8M8 17h5" />
  </svg>
);
const PEOPLE_ICON = (
  <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="9" cy="8" r="3.2" />
    <path d="M3.5 19c.6-3.2 2.8-5 5.5-5s4.9 1.8 5.5 5M15.5 5.2a3 3 0 0 1 0 5.6M17.5 14.3c1.7.6 2.7 2.2 3 4.7" />
  </svg>
);
const GEAR_ICON = (
  <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="12" cy="12" r="3" />
    <path d="M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M5.6 18.4l1.8-1.8M16.6 7.4l1.8-1.8" />
  </svg>
);

export type Page = "logs" | "students" | "settings";

/**
 * 사이드바 화면 틀 (시안 v0.7): 일지 목록 · 학생 명부, 맨 아래 설정.
 * 오른쪽 위 새 상담 버튼은 일지 목록(과 학생 이력)에만 (12-19 김지안).
 * 학생 이력·휴지통은 윗줄 왼쪽에 "← 돌아갈 곳"이 붙는다.
 */
export function Shell(props: {
  page: Page;
  onPage: (p: Page) => void;
  onNew?: () => void;
  newLabel?: string;
  back?: { label: string; onClick: () => void };
  children: ReactNode;
}) {
  const nav = (p: Page, icon: ReactNode, label: string, cls = "nav") => (
    <button type="button" className={cls} aria-current={props.page === p ? "page" : undefined} onClick={() => props.onPage(p)}>
      {icon}
      {label}
    </button>
  );
  return (
    <div className="shell">
      <nav className="side" aria-label="메뉴">
        <Wordmark />
        {nav("logs", LIST_ICON, "일지 목록")}
        {nav("students", PEOPLE_ICON, "학생 명부")}
        {nav("settings", GEAR_ICON, "설정", "nav bottom")}
      </nav>
      <div className="content">
        <div className="content-top">
          {props.back ? (
            <button type="button" className="bback" onClick={props.back.onClick}>
              <span aria-hidden="true">←</span> {props.back.label}
            </button>
          ) : (
            <span />
          )}
          {props.onNew && (
            <button type="button" className="bnew" onClick={props.onNew}>
              <span className="plus" aria-hidden="true">+</span>
              {props.newLabel ?? "새 상담"} <Kbd light>Ctrl+N</Kbd>
            </button>
          )}
        </div>
        <div className="content-in">{props.children}</div>
      </div>
    </div>
  );
}
