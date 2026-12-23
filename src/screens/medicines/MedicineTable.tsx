import type { RefObject } from "react";
import type { Medicine } from "../../api";
import { PENCIL } from "../../components/Brand";
import { Mark } from "../../components/Mark";
import type { ShowToast } from "../../components/Ui";
import { Count } from "../listMotion";
import { DrugLookup } from "./DrugLookup";
import { Expiry } from "./Expiry";
import { PAGE_SIZE } from "./list";
import { Pager } from "./Pager";
import type { MedicineView } from "./useMedicineView";

type RowSettings = { word: string; expiryDays: number; siteName: string; toast: ShowToast };

function HeadRow() {
  return (
    <div className="mrow mhead" role="row">
      <span role="columnheader" className="c-name">약품명</span>
      <span role="columnheader" className="c-unit">단위</span>
      <span role="columnheader" className="c-num">구입 수량</span>
      <span role="columnheader" className="c-num">보유 수량</span>
      <span role="columnheader" className="c-exp">유통기한</span>
      <span role="columnheader" className="c-memo">비고</span>
      <span className="c-tool" />
    </div>
  );
}

/** 보유 수량과 재고 막대(보유 ÷ 구입). 구입 수량이 없으면 막대도 없음 */
function OnHand({ med }: { med: Medicine }) {
  return (
    <span role="cell" className={`c-num have ${med.on_hand === 0 ? "warn" : ""}`}>
      <Count n={med.on_hand} comma />
      {med.purchased > 0 && (
        <span className="gauge" aria-hidden="true">
          <i style={{ width: `${Math.min(100, (med.on_hand / med.purchased) * 100)}%` }} />
        </span>
      )}
    </span>
  );
}

/** 줄 안에 돋보기 단추가 있어 줄은 단추가 아닌 div (Enter·Space로도 고치기) */
function MedicineRow(props: RowSettings & { med: Medicine; selected: boolean; onEdit: () => void }) {
  const { med: m, onEdit } = props;
  return (
    <div
      role="row"
      tabIndex={0}
      data-id={m.id}
      className={`mrow click ${props.selected ? "sel" : ""}`}
      onClick={onEdit}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onEdit();
        }
      }}
      aria-label={`${m.name} 고치기`}
    >
      <span role="cell" className="c-name">
        <span className="nm">
          <Mark text={m.name} word={props.word} />
        </span>
        <DrugLookup name={m.name} site={props.siteName} toast={props.toast} />
      </span>
      <span role="cell" className="c-unit">{m.unit}</span>
      <span role="cell" className="c-num sub">
        <Count n={m.purchased} comma />
      </span>
      <OnHand med={m} />
      <span role="cell" className="c-exp">
        <Expiry value={m.expires_on} days={props.expiryDays} />
      </span>
      <span role="cell" className="c-memo">{m.memo}</span>
      <span className="c-tool" aria-hidden="true">
        {PENCIL}
      </span>
    </div>
  );
}

/** 약품 표 한 쪽. table은 줄 움직임이 잡는 자리 (useTableMotion) */
export function MedicineTable(props: {
  medicineView: MedicineView;
  settings: Omit<RowSettings, "word">;
  editingId: number | null;
  onEdit: (m: Medicine) => void;
  table: RefObject<HTMLDivElement | null>;
}) {
  const { query, shown, rows, cur, pages, setPage } = props.medicineView;
  return (
    <div className="mtable medt" role="table" aria-label="약품 현황" ref={props.table}>
      <HeadRow />
      {rows.map((m) => (
        <MedicineRow key={m.id} {...props.settings} word={query.trim()} med={m} selected={props.editingId === m.id} onEdit={() => props.onEdit(m)} />
      ))}
      {shown.length === 0 && <div className="mempty">{query ? `‘${query}’ 약품이 없어요` : "유통기한이 가까운 약품이 없어요"}</div>}
      {shown.length > PAGE_SIZE && <Pager total={shown.length} cur={cur} pages={pages} onPage={setPage} />}
    </div>
  );
}
