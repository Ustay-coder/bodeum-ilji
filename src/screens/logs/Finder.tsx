import { useState } from "react";
import { SearchInput } from "../../components/SearchInput";
import { SLIDERS } from "../../components/Ui";

/** 검색칸 + 필터 버튼 한 칸. 평소 200폭, 누르거나 글자가 있으면 400폭 */
export function Finder(props: { value: string; onChange: (v: string) => void; picks: number; filterOpen: boolean; onFilter: () => void }) {
  const [focus, setFocus] = useState(false);
  const wide = focus || props.value !== "";
  return (
    <div role="search" className={`finder ${wide ? "wide" : ""}`}>
      <label className="fq">
        <SearchInput
          label="학생 이름·주호소·상담 내용 검색"
          placeholder={wide ? "학생 이름·주호소·상담 내용" : "검색"}
          maxLength={50}
          value={props.value}
          onChange={props.onChange}
          onClear={() => props.onChange("")}
          onFocus={() => setFocus(true)}
          onBlur={() => setFocus(false)}
        />
      </label>
      <button
        type="button"
        className={`fbtn ${props.picks || props.filterOpen ? "on" : ""}`}
        aria-haspopup="dialog"
        aria-expanded={props.filterOpen}
        onClick={props.onFilter}
      >
        {SLIDERS}필터{props.picks > 0 && <span className="badge">{props.picks}</span>}
      </button>
    </div>
  );
}
