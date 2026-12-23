import { useMemo, type CSSProperties, type RefObject } from "react";
import { seatShort, type RecordRow } from "../../api";
import { Mark } from "../../components/Mark";
import { CHEV_R, useProgressive } from "../../components/Ui";
import { countBy, groupRuns } from "../../grouping";
import { dayTitle, hm, isToday, startOfDay } from "../../time";
import type { Found } from "./useLogSearch";

const dayOf = (r: RecordRow) => startOfDay(r.occurred_at);

/** landing: 방금 저장한 줄이면 내려앉는 순서, 아니면 -1 */
function LogRow(props: { row: RecordRow; word: string; landing: number; selected: boolean; onOpen: () => void }) {
  const { row: r, landing } = props;
  return (
    <button
      type="button"
      data-id={r.id}
      className={`lr ${landing >= 0 ? "new" : ""} ${props.selected ? "sel" : ""}`}
      style={landing >= 0 ? ({ "--i": landing } as CSSProperties) : undefined}
      onClick={props.onOpen}
    >
      <span className="tm">{hm(r.occurred_at)}</span>
      <span className="who">
        <span className="st">{seatShort(r.student)}</span>
        <span className="nm">{r.student.name}</span>
      </span>
      <span className="cat" title={r.categories.join(", ")}>
        {r.categories[0] ?? ""}
        {r.categories.length > 1 && <span className="more2"> 외 {r.categories.length - 1}</span>}
      </span>
      <span className="cc">
        <Mark text={r.chief_complaint ?? ""} word={props.word} />
      </span>
      <span className="act">
        {r.actions.join(", ")}
        {r.action_memo ? ` (${r.action_memo})` : ""}
      </span>
      {CHEV_R}
    </button>
  );
}

/** 날짜별 카드. days·edge는 줄 움직임이 잡는 자리 (useRowMotion) */
export function DayCards(props: {
  found: Found;
  highlight: number[];
  openId: number | null;
  onOpen: (id: number) => void;
  days: RefObject<HTMLDivElement | null>;
  edge: RefObject<HTMLSpanElement | null>;
}) {
  const { r: result, filter } = props.found;
  const more = useProgressive(result.items.length, result);
  // 나눠 그려도 날짜별 건수는 전체 기준
  const perDay = useMemo(() => countBy(result.items, dayOf), [result]);
  const groups = useMemo(() => groupRuns(result.items.slice(0, more.n), dayOf), [result, more.n]);

  return (
    <div className="days" ref={props.days}>
      <span className="seledge" ref={props.edge} aria-hidden="true" />
      {groups.map(({ key: day, rows }) => (
        <section key={day} aria-label={dayTitle(day)}>
          <div className="dayh">
            <span className="t">{dayTitle(day)}</span>
            {isToday(day) && <span className="today">오늘</span>}
            <span className="n">{perDay.get(day)}건</span>
          </div>
          <div className="day2">
            {rows.map((r) => (
              <LogRow
                key={r.id}
                row={r}
                word={filter.keyword ?? ""}
                landing={props.highlight.indexOf(r.id)}
                selected={props.openId === r.id}
                onOpen={() => props.onOpen(r.id)}
              />
            ))}
          </div>
        </section>
      ))}
      {more.sentinel}
      {result.truncated && !more.sentinel && (
        <p className="muted small" style={{ textAlign: "center" }}>
          최근 {result.items.length.toLocaleString()}건까지만 보여요. 기간을 줄이거나 필터를 써 주세요.
        </p>
      )}
    </div>
  );
}
