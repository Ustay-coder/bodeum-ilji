import { SearchInput } from "../../components/SearchInput";

const GRADES = ["전체", "1학년", "2학년", "3학년", "4학년", "5학년", "6학년"];

/** 학년 탭 + 검색. grade 0은 전체. 찾는 동안에는 모든 학년에서 찾으므로 켜진 탭이 없다 */
export function RosterBar(props: { grade: number; onGrade: (grade: number) => void; query: string; onQuery: (q: string) => void }) {
  const { grade, query, onQuery } = props;
  return (
    <div className="lbar">
      <div className="tabs2" role="tablist" aria-label="학년">
        {GRADES.map((name, i) => (
          <button key={name} type="button" role="tab" aria-selected={grade === i && !query.trim()} onClick={() => props.onGrade(i)}>
            {name}
          </button>
        ))}
      </div>
      <label className={`finder solo ${query ? "wide" : ""}`}>
        <span className="fq">
          <SearchInput label="학생 찾기" placeholder="이름·초성·2-3-15" maxLength={30} value={query} onChange={onQuery} onClear={() => onQuery("")} />
        </span>
      </label>
    </div>
  );
}
