import { useEffect } from "react";

/** 화면 아래 알림. ms가 지나면 닫힌다. */
export function Toast(props: { title: string; detail?: string; ms?: number; onDone: () => void }) {
  const { ms = 5000, onDone } = props;
  useEffect(() => {
    const t = window.setTimeout(onDone, ms);
    return () => window.clearTimeout(t);
  }, [ms, onDone]);
  return (
    <div className="toast" role="status">
      <b>{props.title}</b>
      {props.detail && <span>{props.detail}</span>}
    </div>
  );
}
