import type { SearchResult } from "../../api";
import { Count } from "../listMotion";
import { countPicks, periodLabel, type LogsView } from "./view";

const DOWNLOAD = (
  <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M12 4v11M7 10.5l5 5 5-5M5 20h14" />
  </svg>
);

/** 건수 요약 한 줄: 기간·검색어·필터 수, 분류별 건수, 내보내기 */
export function LogsSummary(props: { view: LogsView; result: SearchResult; drawnBefore: boolean; onExport: () => void }) {
  const { view, result } = props;
  const keyword = view.keyword.trim();
  const picks = countPicks(view);
  return (
    <div className="sumline">
      <span>
        {periodLabel(view)}
        {keyword && ` · ‘${keyword}’ 검색`}
        {picks > 0 && ` · 필터 ${picks}개`}{" "}
        <b>
          <Count n={result.total} />건
        </b>
      </span>
      {result.by_category.length > 0 && <span className="bar" aria-hidden="true" />}
      <span className="cats">
        {result.by_category.map((c, i) => (
          <span key={c.id}>
            {i > 0 && <span className="sep"> · </span>}
            {c.name}{" "}
            <b className="n">
              {/* 새로 생긴 분류는 0에서 (처음 그릴 때는 바로) */}
              <Count n={c.count} from={props.drawnBefore ? 0 : c.count} />
            </b>
          </span>
        ))}
      </span>
      {result.total > 0 && (
        <button type="button" className="tbtn xbtn2" onClick={props.onExport}>
          {DOWNLOAD}
          내보내기
        </button>
      )}
    </div>
  );
}
