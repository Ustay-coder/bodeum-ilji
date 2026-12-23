import type { ReactNode } from "react";

/** 오른쪽 패널 머리: 누구(무엇)인지, 그 아래 설명 한 줄, 닫기 */
export function PanelHead(props: { name: ReactNode; meta: ReactNode; onClose: () => void }) {
  return (
    <div className="p-student">
      <div>
        <div className="p-name">{props.name}</div>
        <div className="p-meta">{props.meta}</div>
      </div>
      <button type="button" className="xbtn" aria-label="닫기" onClick={props.onClose}>
        ✕
      </button>
    </div>
  );
}
