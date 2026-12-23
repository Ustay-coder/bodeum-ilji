import { useCallback, useState } from "react";
import type { ToastMsg } from "../components/Ui";
import { reducedMotion } from "../screens/onboarding/motion";
import type { Screen } from "./screens";

/** 준비 완료 막에 보일, 등록한 학생 수와 이름 몇 개. 명부 없이 시작하면 빈 값 */
export type Roster = { count: number; names: string[] };
const NO_ROSTER: Roster = { count: 0, names: [] };

/** 준비 완료 막이 걷히고 ①이 올라올 때까지 (시안: 2초). 움직임을 줄인 PC는 막이 더 빨리 걷힌다 */
const TOAST_DELAY_MS = 2000;
const TOAST_DELAY_REDUCED_MS = 1200;

/** 온보딩 04 준비 완료 막(색종이)과, 그 아래 첫 상담 기록으로 넘어가기 */
export function useOnboarding(go: (to: Screen) => void, showToastAfter: (t: ToastMsg, delay: number) => void) {
  const [ready, setReady] = useState<Roster | null>(null);
  const finishOnboarding = useCallback(
    (toast: ToastMsg, roster: Roster = NO_ROSTER) => {
      setReady(roster);
      go({ kind: "record", n: 0, intro: true });
      showToastAfter(toast, reducedMotion() ? TOAST_DELAY_REDUCED_MS : TOAST_DELAY_MS);
    },
    [go, showToastAfter],
  );
  const closeReady = useCallback(() => setReady(null), []);
  return { ready, closeReady, finishOnboarding };
}
