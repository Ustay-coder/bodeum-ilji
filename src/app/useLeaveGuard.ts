import { useRef, useState } from "react";
import type { NavPage } from "../components/Sidebar";
import type { ShowToast } from "../components/Ui";
import type { Leave, LeaveAsk } from "../components/leave";
import { DRAFT_KEPT } from "./messages";

/** 나가기 전에 띄운 물음. onGo: 그래도 나가기 */
export type LeaveQuestion = LeaveAsk & { onGo: () => void };

const DRAFT_FAILED: LeaveAsk = { title: "임시 저장하지 못했어요", sub: "지금 나가면 쓴 내용이 지워져요." };

/** 메뉴와 로고로 옮겨 가기. 단계 화면이면 쓰던 내용을 저장하거나 물어본 뒤에 open을 부른다 */
export function useLeaveGuard(open: (to: NavPage) => void, showToast: ShowToast) {
  /** 지금 떠 있는 단계 화면이 LeaveContext로 등록한 나가는 길 */
  const leaveRef = useRef<Leave | null>(null);
  const [question, setQuestion] = useState<LeaveQuestion | null>(null);
  const stay = () => setQuestion(null);

  const leaveTo = async (to: NavPage) => {
    const leaving = leaveRef.current;
    stay();
    const out = await leaving?.out?.();
    // 기다리는 동안 이미 다른 화면으로 갔으면 그대로 둔다
    if (leaving && !leaveRef.current) return;
    const move = () => {
      stay();
      open(to);
    };
    if (out === "failed") return setQuestion({ ...DRAFT_FAILED, onGo: move });
    // 아무것도 쓰지 않은 새 상담에서 다시 새 상담을 누르면 할 일이 없다
    if (out === "idle" && to === "new") return;
    if (out === "saved" && to !== "new") showToast(DRAFT_KEPT);
    move();
  };
  const navigate = (to: NavPage) => {
    const ask = leaveRef.current?.ask?.();
    if (ask) setQuestion({ ...ask, onGo: () => void leaveTo(to) });
    else void leaveTo(to);
  };

  return { leaveRef, question, stay, navigate };
}
