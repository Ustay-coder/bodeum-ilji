import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { reducedMotion } from "../screens/onboarding/motion";
import { isWizard, type RecordStep, type Screen } from "./screens";

const FOLD_KEY = "bodeum.sideFold";
/** 사이드바가 접히거나 펼쳐질 때 본문 가운데가 옮겨 가는 거리: (240 − 64) / 2 */
const SHIFT_PX = 88;

/** 상담 기록 안에서 저절로 접히거나 펼쳐지면 위쪽 단계 표시가 툭 튀지 않고 미끄러져 간다 */
function useRecordTopSlide(stage: RefObject<HTMLElement | null>, now: { folded: boolean; wizard: boolean; n: number }) {
  const { folded, wizard, n } = now;
  const last = useRef({ folded, wizard, n: -1 });
  useLayoutEffect(() => {
    const before = last.current;
    last.current = { folded, wizard, n };
    const sameRecord = n >= 0 && before.n === n;
    // 직접 접은 것(wizard가 그대로)은 Sidebar가 움직임을 맡는다
    const foldedByStep = before.wizard !== wizard && before.folded !== folded;
    if (!sameRecord || !foldedByStep || reducedMotion()) return;
    stage.current
      ?.querySelector(".rec-top")
      ?.animate([{ transform: `translateX(${folded ? SHIFT_PX : -SHIFT_PX}px)` }, { transform: "none" }], {
        duration: 220,
        easing: "cubic-bezier(.3,.7,.2,1)",
      });
  }, [stage, folded, wizard, n]);
}

/** 사이드바 접힘. 직접 접은 상태는 기억하고, 단계 화면 안에서 펼친 것은 그 화면에서만 */
export function useSidebarFold(screen: Screen, stage: RefObject<HTMLElement | null>) {
  const [manual, setManual] = useState(() => localStorage.getItem(FOLD_KEY) === "1");
  const [openInWizard, setOpenInWizard] = useState(false);
  const [reported, setReported] = useState<RecordStep>({ n: 0, step: 0 });

  const wizard = isWizard(screen, reported);
  const folded = wizard ? !openInWizard : manual;
  const n = screen.kind === "record" ? screen.n : -1;
  useEffect(() => {
    if (!wizard) setOpenInWizard(false);
  }, [wizard]);
  useRecordTopSlide(stage, { folded, wizard, n });

  const toggleFold = () => {
    if (wizard) return setOpenInWizard((open) => !open);
    localStorage.setItem(FOLD_KEY, manual ? "0" : "1");
    setManual(!manual);
  };
  const onRecordStep = useCallback((step: number) => setReported({ n, step }), [n]);

  return { folded, toggleFold, onRecordStep };
}
