import type { CSSProperties } from "react";
import { Kbd } from "./Brand";
import type { ToastMsg } from "./Ui";

/** 화면 아래 가운데 알림. steps가 있으면 체크 아래에 끝낸 단계 수만큼 점이 찍힌다 */
export function Toast({ toast, onClose }: { toast: ToastMsg; onClose: () => void }) {
  const { action, steps = 0 } = toast;
  return (
    <div className="toast2" role="status">
      <span className="tmark">
        <svg aria-hidden="true" width="28" height="28" viewBox="0 0 28 28">
          <circle cx="14" cy="14" r="14" fill="#5548A8" />
          <path d="M8 14.5l4 4 8-9" fill="none" stroke="#FFFFFF" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        {steps > 0 && (
          <span className="tsteps" aria-hidden="true">
            {Array.from({ length: steps }, (_, i) => (
              <span key={i} style={{ "--i": i } as CSSProperties} />
            ))}
          </span>
        )}
      </span>
      <span style={{ display: "flex", flexDirection: "column", gap: 2 }}>
        <span className="t1">{toast.title}</span>
        {toast.detail && <span className="t2">{toast.detail}</span>}
      </span>
      {action && (
        <button
          type="button"
          className="tact"
          onClick={() => {
            action.onClick();
            onClose();
          }}
        >
          {action.label}
          {action.keys && <Kbd light>{action.keys}</Kbd>}
        </button>
      )}
    </div>
  );
}
