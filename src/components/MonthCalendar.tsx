import { monthCells, monthStart } from "../screens/logs/calendar";
import { WD } from "../time";

/** 달력 한 칸의 모양. label은 숫자만으로 모자랄 때 읽어 줄 말, dot은 숫자 아래 점 */
export type DayLook = { className: string; pressed: boolean; label?: string; dot?: boolean };

/** 한 달 달력. 날마다의 모양은 쓰는 화면이 정한다 (기간 선택, 할 일) */
export function MonthCalendar(props: {
  /** 그 달 1일 0시 (ms) */
  month: number;
  onMonth: (month: number) => void;
  onPick: (day: number) => void;
  look: (day: number) => DayLook;
}) {
  const { month } = props;
  const shown = new Date(month);
  return (
    <div className="cal">
      <div className="cal-head">
        <button type="button" aria-label="이전 달" onClick={() => props.onMonth(monthStart(month, -1))}>
          ‹
        </button>
        <span>
          {shown.getFullYear()}년 {shown.getMonth() + 1}월
        </span>
        <button type="button" aria-label="다음 달" onClick={() => props.onMonth(monthStart(month, 1))}>
          ›
        </button>
      </div>
      <div className="cal-grid">
        {WD.map((w, i) => (
          <span key={w} className={`wd ${i === 0 || i === 6 ? "we" : ""}`}>
            {w}
          </span>
        ))}
        {monthCells(month).map((day, i) => {
          if (day === null) return <span key={`e${i}`} />;
          const { className, pressed, label, dot } = props.look(day);
          return (
            <button key={day} type="button" className={className} aria-pressed={pressed} aria-label={label} onClick={() => props.onPick(day)}>
              <span>{new Date(day).getDate()}</span>
              {dot && <i aria-hidden="true" />}
            </button>
          );
        })}
      </div>
    </div>
  );
}
