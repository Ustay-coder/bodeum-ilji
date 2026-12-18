import { Fragment } from "react";

export type StepItem = { label: string; sub?: string };

/** 위쪽 단계 표시. 지난 단계는 체크, 지금 단계는 테두리. */
export function Stepper(props: { steps: StepItem[]; current: number; label: string }) {
  return (
    <ol className="stepper" aria-label={props.label}>
      {props.steps.map((s, i) => {
        const state = i < props.current ? "done" : i === props.current ? "current" : "todo";
        return (
          <Fragment key={s.label}>
            {i > 0 && <li aria-hidden="true" className={`line ${i <= props.current ? "done" : ""}`} />}
            <li className={state} aria-current={state === "current" ? "step" : undefined}>
              <span className="dot">{state === "done" ? <Check /> : i + 1}</span>
              <span className="step-label">
                <b>{s.label}</b>
                {s.sub && <span>{s.sub}</span>}
              </span>
            </li>
          </Fragment>
        );
      })}
    </ol>
  );
}

function Check() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-label="완료">
      <path d="M5 12l5 5L20 7" />
    </svg>
  );
}
