import { useCallback, useEffect, useRef, useState } from "react";
import type { ToastMsg } from "../components/Ui";

/** seq: 같은 알림이 잇달아 떠도 새로 그리도록 붙이는 번호 */
export type ShownToast = ToastMsg & { seq: number };

/** 화면 아래 알림 하나. 새 알림은 떠 있는 알림과 기다리던 알림을 대신한다 */
export function useToast() {
  const [toast, setToast] = useState<ShownToast | null>(null);
  const seq = useRef(0);
  const waiting = useRef(0);

  const showToast = useCallback((t: ToastMsg) => {
    window.clearTimeout(waiting.current);
    seq.current += 1;
    setToast({ ...t, seq: seq.current });
  }, []);
  const showToastAfter = useCallback(
    (t: ToastMsg, delay: number) => {
      window.clearTimeout(waiting.current);
      waiting.current = window.setTimeout(() => showToast(t), delay);
    },
    [showToast],
  );
  const closeToast = useCallback(() => setToast(null), []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(closeToast, toast.ms);
    return () => window.clearTimeout(timer);
  }, [toast, closeToast]);

  return { toast, showToast, showToastAfter, closeToast };
}
