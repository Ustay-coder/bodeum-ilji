import { useState } from "react";
import { AddMenu } from "../components/AddMenu";

/** 약품 현황 오른쪽 위 "+ 약품 추가 ▾" */
export function MedAddButton(props: { onOne: () => void; onImport: () => void }) {
  const [open, setOpen] = useState(false);
  const choose = (action: () => void) => () => {
    setOpen(false);
    action();
  };
  return (
    <span className="addw">
      <button type="button" className="bnew" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <span className="plus" aria-hidden="true">
          +
        </span>
        약품 추가
        <span className="chv" aria-hidden="true">
          ▾
        </span>
      </button>
      {open && (
        <AddMenu
          className="medmenu"
          onClose={() => setOpen(false)}
          items={[
            { title: "한 가지 추가", note: "오른쪽에 입력 창이 열려요", onPick: choose(props.onOne) },
            { title: "엑셀로 가져오기", note: "약품 목록을 한꺼번에", onPick: choose(props.onImport) },
          ]}
        />
      )}
    </span>
  );
}
