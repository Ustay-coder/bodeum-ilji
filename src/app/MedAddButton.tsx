import { useState } from "react";
import { MedAddMenu } from "../screens/Medicines";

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
      {open && <MedAddMenu onClose={() => setOpen(false)} onOne={choose(props.onOne)} onImport={choose(props.onImport)} />}
    </span>
  );
}
