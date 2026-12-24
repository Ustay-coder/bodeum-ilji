import type { ReactNode } from "react";
import { Kbd } from "./Brand";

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

/** 고치기 패널 아래 줄: 왼쪽 지우기(새로 넣는 중이면 없음), 오른쪽 취소·저장 */
export function PanelFoot(props: { remove?: { label: string; onClick: () => void }; busy: boolean; onClose: () => void; onSave: () => void }) {
  return (
    <>
      {props.remove && (
        <button type="button" className="lnk danger" style={{ marginRight: "auto" }} onClick={props.remove.onClick}>
          {props.remove.label}
        </button>
      )}
      <button type="button" className="b2 sm" onClick={props.onClose}>
        취소
      </button>
      <button type="button" className="b1 sm" disabled={props.busy} onClick={props.onSave}>
        저장 <Kbd light>Ctrl+Enter</Kbd>
      </button>
    </>
  );
}
