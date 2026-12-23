import { useCallback, useEffect, useRef, useState } from "react";
import { CHECK } from "../../components/Brand";

const KEY = "bodeum.stepHint";
/** 이만큼 상담을 쓰는 동안만 보여 준다 */
const TIMES = 3;

const seen = () => Number(localStorage.getItem(KEY) ?? 0) || 0;

/** 체크 표시로 돌아갈 수 있다는 안내 (v0.1.6). 처음 세 번의 상담까지, 한 번 써 보거나 닫으면 다시 안 보인다 */
export function useStepHint(active: boolean) {
  const [on, setOn] = useState(() => seen() < TIMES);
  const counted = useRef(false);
  useEffect(() => {
    if (!active || !on || counted.current) return;
    counted.current = true;
    localStorage.setItem(KEY, String(seen() + 1));
  }, [active, on]);
  const done = useCallback(() => {
    localStorage.setItem(KEY, String(TIMES));
    setOn(false);
  }, []);
  return { show: active && on, done };
}

export function StepHint(props: { onClose: () => void }) {
  return (
    <div className="stephint" role="note">
      <div className="stephint-in">
        <span className="ck">{CHECK}</span>
        <span className="grow">위의 체크 표시를 누르면 그 단계로 돌아가요. 로고를 누르면 처음 화면으로 가요.</span>
        <button type="button" className="lnk" onClick={props.onClose}>
          알겠어요
        </button>
      </div>
    </div>
  );
}
