import { createContext, useContext, useLayoutEffect, type RefObject } from "react";

/** 나가기 전에 물을 말 */
export type LeaveAsk = { title: string; sub: string };

/**
 * 단계 화면이 떠 있을 때 메뉴나 로고로 나가는 길 (v0.1.6). 화면이 스스로 등록하고, app/useLeaveGuard가 나가기 전에 부른다.
 * ask: 저장되지 않은 내용이 있으면 물을 말, 없으면 null.
 * out: 나가기 직전 정리(임시 저장, 가져오기 취소). "idle" 쓴 것이 없음, "saved" 임시 저장함, "failed" 저장 못 함.
 */
export type Leave = {
  ask?: () => LeaveAsk | null;
  out?: () => Promise<"idle" | "saved" | "failed" | void>;
};

export const LeaveContext = createContext<RefObject<Leave | null> | null>(null);

export function useLeave(leave: Leave) {
  const ref = useContext(LeaveContext);
  useLayoutEffect(() => {
    if (!ref) return;
    ref.current = leave;
    return () => {
      if (ref.current === leave) ref.current = null;
    };
  });
}
