import type { ReactNode } from "react";
import { Kbd } from "./Brand";

export type Page = "todos" | "logs" | "students" | "medicines" | "transports" | "stats" | "settings";

/**
 * 메뉴로 가는 화면의 본문 틀. 왼쪽 메뉴는 Sidebar가 그린다 (v0.1.6).
 * 오른쪽 위 새 상담 버튼은 일지 목록(과 학생 이력)에만 (12-19 김지안).
 * 학생 이력·휴지통은 윗줄 왼쪽에 "← 돌아갈 곳"이 붙는다.
 */
export function Shell(props: {
  onNew?: () => void;
  newLabel?: string;
  back?: { label: string; onClick: () => void };
  /** 새 상담 버튼 대신 오른쪽 위에 둘 것 (약품 현황의 "+ 약품 추가 ▾") */
  action?: ReactNode;
  /** 제목 위 알림 줄 (백업 알림) */
  banner?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="shell">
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
