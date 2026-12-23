import { useState, type ReactNode } from "react";
import { SearchInput } from "../../components/SearchInput";
import { DOWNLOAD } from "../../components/Ui";
import { Count } from "../listMotion";
import type { MedView } from "./list";

function ViewTab(props: { selected: boolean; onPick: () => void; children: ReactNode }) {
  return (
    <button type="button" role="tab" aria-selected={props.selected} onClick={props.onPick}>
      {props.children}
    </button>
  );
}

/**
 * 보기 묶음 하나: 전체 · 다 쓴 약품 · 유통기한 임박. 누르면 그 약품만
 * (12-21 김지안 "따로따로 노는 느낌" → 일지 목록 기간 탭과 같은 모양의 한 묶음)
 */
function ViewTabs(props: { view: MedView; counts: Record<MedView, number>; countFrom: Partial<Record<MedView, number>>; onPick: (v: MedView) => void }) {
  const { view, counts, countFrom, onPick } = props;
  return (
    <span className="tabs2 mview" role="tablist" aria-label="약품 보기">
      <ViewTab selected={view === "all"} onPick={() => onPick("all")}>
        전체{" "}
        <b>
          <Count n={counts.all} from={countFrom.all} />
        </b>
      </ViewTab>
      {(counts.out > 0 || view === "out") && (
        <ViewTab selected={view === "out"} onPick={() => onPick("out")}>
          다 쓴 약품{" "}
          <b className="warn">
            <Count n={counts.out} from={countFrom.out} />
          </b>
        </ViewTab>
      )}
      {(counts.soon > 0 || view === "soon") && (
        <ViewTab selected={view === "soon"} onPick={() => onPick("soon")}>
          유통기한 임박{" "}
          <b className="warn">
            <Count n={counts.soon} />
          </b>
        </ViewTab>
      )}
    </span>
  );
}

/** 검색: 평소엔 돋보기 단추만, 누르면 칸이 왼쪽으로 늘어난다 (일지 목록 검색칸처럼). 글자가 있으면 펼친 채 */
function MedicineSearch(props: { query: string; onSearch: (q: string) => void; onClear: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <label className={`finder icon ${open || props.query ? "wide" : ""}`} title="약품 검색">
      <span className="fq">
        <SearchInput
          label="약품 검색"
          placeholder="약품 이름·비고"
          maxLength={30}
          value={props.query}
          onChange={props.onSearch}
          onClear={props.onClear}
          clearLabel="검색어 지우기"
          keepFocus
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onEmptyEsc={(input) => input.blur()}
        />
      </span>
    </label>
  );
}

/** 표 위 한 줄: 보기 묶음, 검색, 엑셀로 내보내기 */
export function MedicineToolbar(props: {
  view: MedView;
  counts: Record<MedView, number>;
  /** 숫자를 세어 갈 때의 출발 값. 없으면 바로 새 값 */
  countFrom: Partial<Record<MedView, number>>;
  onView: (v: MedView) => void;
  query: string;
  onSearch: (q: string) => void;
  onClearSearch: () => void;
  onExport: () => void;
}) {
  return (
    <div className="msum">
      <ViewTabs view={props.view} counts={props.counts} countFrom={props.countFrom} onPick={props.onView} />
      <span className="msum-r">
        <MedicineSearch query={props.query} onSearch={props.onSearch} onClear={props.onClearSearch} />
        <button type="button" className="ibtn" onClick={props.onExport} aria-label="엑셀로 내보내기" title="엑셀로 내보내기">
          {DOWNLOAD}
        </button>
      </span>
    </div>
  );
}
