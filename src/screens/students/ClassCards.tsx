import { useMemo } from "react";
import { sexLabel, statusLabel, type RosterRow } from "../../api";
import { Mark } from "../../components/Mark";
import { CHEV_R, useProgressive } from "../../components/Ui";
import { countBy, groupRuns } from "../../grouping";
import { md } from "../../time";
import { isChosung } from "./search";

const classOf = ({ student: s }: RosterRow) => `${s.grade}-${s.class_no}`;
const classTitle = ({ student: s }: RosterRow) => (s.grade != null && s.class_no != null ? `${s.grade}학년 ${s.class_no}반` : "학년·반 없음");

function StudentRow(props: { row: RosterRow; word: string; selected: boolean; faded: boolean; onOpen: () => void }) {
  const { student: s, count, last_at } = props.row;
  return (
    <button type="button" className={`srow ${props.selected ? "sel" : ""} ${props.faded ? "out" : ""}`} onClick={props.onOpen}>
      <span className="no">{s.number != null ? `${s.number}번` : ""}</span>
      <span className="nm">
        <span>
          <Mark text={s.name} word={props.word} />
        </span>
        {s.status !== "enrolled" && <span className="tag">{statusLabel(s.status)}</span>}
      </span>
      <span className="sx">{sexLabel(s.sex)}</span>
      <span className="cnt">상담 {count ? <b>{count}건</b> : <span className="none">없음</span>}</span>
      <span className="last">{last_at ? `최근 ${md(last_at)}` : ""}</span>
      {CHEV_R}
    </button>
  );
}

/** 반별 카드. inactive면 전출·졸업한 학생이라 흐리게 */
export function ClassCards(props: { rows: RosterRow[]; word: string; inactive: boolean; openId: number | null; onOpen: (id: number) => void }) {
  const { rows } = props;
  const more = useProgressive(rows.length, rows);
  // 나눠 그려도 반 인원은 전체 기준
  const perClass = useMemo(() => countBy(rows, classOf), [rows]);
  const classes = useMemo(() => groupRuns(rows.slice(0, more.n), classOf), [rows, more.n]);
  // 초성으로 찾으면 이름에 그대로 든 글자가 아니라 표시하지 않는다
  const word = isChosung(props.word) ? "" : props.word;
  return (
    <div className="days">
      {classes.map((c) => (
        <section key={c.key} aria-label={classTitle(c.rows[0])}>
          <div className="dayh">
            <span className="t">{classTitle(c.rows[0])}</span>
            <span className="n">{perClass.get(c.key)}명</span>
          </div>
          <div className="day2">
            {c.rows.map((r) => (
              <StudentRow
                key={r.student.id}
                row={r}
                word={word}
                selected={props.openId === r.student.id}
                faded={props.inactive}
                onOpen={() => props.onOpen(r.student.id)}
              />
            ))}
          </div>
        </section>
      ))}
      {more.sentinel}
    </div>
  );
}
