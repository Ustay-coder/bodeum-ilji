import { Fragment } from "react";
import { CHECK } from "./Brand";

/**
 * 위쪽 단계 표시 (시안 "설계 · 스테퍼"). 완료=체크 원(누르면 그 단계로), 현재=번호+이름 알약, 남은=번호 원.
 * 선은 남는 폭을 나눠 가져 처음·끝 원이 늘 같은 자리에 있다.
 */
export function Steps(props: { labels: string[]; current: number; label: string; onGo?: (i: number) => void; width?: number }) {
  return (
    <ol className="stp" aria-label={props.label} style={props.width ? { width: props.width } : undefined}>
      {props.labels.map((name, i) => {
        const state = i < props.current ? "done" : i === props.current ? "cur" : "todo";
        return (
          <Fragment key={name}>
            {i > 0 && <li aria-hidden="true" className={`ln ${i <= props.current ? "on" : ""}`} />}
            <li className={state} aria-current={state === "cur" ? "step" : undefined}>
              {state === "done" && props.onGo ? (
                <button key="done" type="button" className="dot2" onClick={() => props.onGo?.(i)} aria-label={`${i + 1}단계 ${name}로 돌아가기`}>
                  {CHECK}
                  <span className="tip" aria-hidden="true">
                    {name} 단계로 돌아가기
                  </span>
                </button>
              ) : state === "cur" ? (
                <span key="cur" className="dot2">
                  <span className="num">{i + 1}</span>
                  <span className="nm">{name}</span>
                </span>
              ) : (
                <span key={state} className="dot2" aria-label={`${i + 1}단계 ${name}${state === "done" ? " 완료" : ""}`}>
                  {state === "done" ? CHECK : i + 1}
                </span>
              )}
            </li>
          </Fragment>
        );
      })}
    </ol>
  );
}
