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
const MED_ICON = (
  <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <rect x="5" y="3" width="14" height="5" rx="1.5" />
    <path d="M6.5 8h11v11a2 2 0 0 1-2 2h-7a2 2 0 0 1-2-2z" />
    <path d="M12 11.5v5M9.5 14h5" />
  </svg>
);
const GEAR_ICON = (
  <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="12" cy="12" r="3" />
    <path d="M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M5.6 18.4l1.8-1.8M16.6 7.4l1.8-1.8" />
  </svg>
);

export type Page = "logs" | "students" | "medicines" | "settings";

/**
 * 사이드바 화면 틀 (시안 v0.8): 일지 목록 · 학생 명부 · 약품 현황, 맨 아래 설정. 자료 백업은 설정 안 (12-19 김지안).
 * 오른쪽 위 새 상담 버튼은 일지 목록(과 학생 이력)에만 (12-19 김지안).
 * 학생 이력·휴지통은 윗줄 왼쪽에 "← 돌아갈 곳"이 붙는다.
 */
export function Shell(props: {
  page: Page;
  onPage: (p: Page) => void;
  onNew?: () => void;
  newLabel?: string;
  back?: { label: string; onClick: () => void };
  /** 새 상담 버튼 대신 오른쪽 위에 둘 것 (약품 현황의 "+ 약품 추가 ▾") */
  action?: ReactNode;
  /** 제목 위 알림 줄 (백업 알림) */
  banner?: ReactNode;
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
        {nav("medicines", MED_ICON, "약품 현황")}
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
          {props.action}
          {!props.action && props.onNew && (
            <button type="button" className="bnew" onClick={props.onNew}>
              <span className="plus" aria-hidden="true">+</span>
              {props.newLabel ?? "새 상담"} <Kbd light>Ctrl+N</Kbd>
            </button>
          )}
        </div>
        <div className="content-in">
          {props.banner}
          {props.children}
        </div>
      </div>
    </div>
  );
}
