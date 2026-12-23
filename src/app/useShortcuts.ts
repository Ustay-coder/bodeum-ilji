import { useEffect } from "react";
import { isMenuScreen } from "./screens";
import type { Navigation } from "./useNavigation";
import type { ShownToast } from "./useToast";

function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.matches("input, textarea, select") || target.isContentEditable;
}

/**
 * Ctrl+N 새 상담 (FR-G01), 학생 이력에서는 그 학생으로. Ctrl+Z 알림의 되돌리기.
 * 상담 기록·고치기 중의 Ctrl+N과 글을 쓰는 중의 Ctrl+Z는 무시한다.
 */
export function useShortcuts(nav: Navigation, toast: ShownToast | null, closeToast: () => void) {
  const { screen, newRecord, newRecordFor } = nav;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.ctrlKey || e.altKey || e.shiftKey) return;
      const key = e.key.toLowerCase();
      if (key === "n" && isMenuScreen(screen)) {
        e.preventDefault();
        if (screen.kind === "history") newRecordFor(screen.studentId);
        else newRecord();
      } else if (key === "z" && toast?.action && !isTyping(e.target)) {
        e.preventDefault();
        toast.action.onClick();
        closeToast();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [screen, toast, newRecord, newRecordFor, closeToast]);
}
