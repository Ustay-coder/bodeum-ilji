import { useState } from "react";
import { Kbd } from "../../components/Brand";
import { MonthCalendar } from "../../components/MonthCalendar";
import { useEsc } from "../../components/Ui";
import { addDays, daysBetween, monthRange, parseYmd, schoolYearRange, termRange, ymd, type Range } from "../../time";
import { dayClass, monthStart, pickDay, type DayRange, type Picking } from "./calendar";

/** 자주 쓰는 기간. 누를 때의 날짜로 계산한다 */
const QUICK: [string, () => Range][] = [
  ["지난 달", () => monthRange(Date.now(), -1)],
  ["1학기", () => termRange(1)],
  ["2학기", () => termRange(2)],
  ["올해 학년도", () => schoolYearRange()],
];

// 목록 조건의 기간은 끝 날짜 다음날 0시까지(Range)이고, 이 창에서는 끝 날짜를 그대로 보여 준다(DayRange)
const toDays = (r: Range): DayRange => ({ from: r.from, to: addDays(r.to, -1) });
const toRange = (r: DayRange): Range => ({ from: r.from, to: addDays(r.to, 1) });

function DateField(props: { label: string; active: boolean; value: number; onFocus: () => void; onChange: (day: number) => void }) {
  return (
    <label className={props.active ? "on" : ""}>
      <span>{props.label}</span>
      <input
        type="date"
        value={ymd(props.value)}
        onFocus={props.onFocus}
        onChange={(e) => {
          const day = parseYmd(e.target.value);
          if (day !== null) props.onChange(day);
        }}
      />
    </label>
  );
}

/** 기간 선택: 자주 쓰는 기간 칩 + 시작·끝 칸 + 달력. 달력은 처음 누르면 시작, 다음에 누르면 끝 */
export function RangePopover(props: { value: Range; onApply: (r: Range) => void; onClose: () => void }) {
  const [range, setRange] = useState(() => toDays(props.value));
  const [picking, setPicking] = useState<Picking>("from");
  const [month, setMonth] = useState(() => monthStart(range.to));
  useEsc(props.onClose);
  const valid = range.to >= range.from;

  const apply = () => valid && props.onApply(toRange(range));
  const quick = (r: Range) => {
    setRange(toDays(r));
    setMonth(monthStart(r.from));
  };
  const pick = (day: number) => {
    const next = pickDay(range, picking, day);
    setRange(next.range);
    setPicking(next.picking);
  };
  const applyOnEnter = (e: React.KeyboardEvent) => {
    // 단추 위에서 누른 Enter는 그 단추를 누른 것
    if (e.key !== "Enter" || e.target instanceof HTMLButtonElement) return;
    e.preventDefault();
    apply();
  };

  return (
    <>
      <div className="clickaway" onClick={props.onClose} />
      <div className="pop rangepop" role="dialog" aria-label="기간 선택" onKeyDown={applyOnEnter}>
        <div className="qchips">
          {QUICK.map(([name, rangeNow]) => (
            <button key={name} type="button" className="fchip" onClick={() => quick(rangeNow())}>
              {name}
            </button>
          ))}
        </div>
        <div className="rfields">
          <DateField label="시작" active={picking === "from"} value={range.from} onFocus={() => setPicking("from")} onChange={(from) => setRange((r) => ({ ...r, from }))} />
          <span className="tilde">~</span>
          <DateField label="끝" active={picking === "to"} value={range.to} onFocus={() => setPicking("to")} onChange={(to) => setRange((r) => ({ ...r, to }))} />
        </div>
        <MonthCalendar
          month={month}
          onMonth={setMonth}
          onPick={pick}
          look={(day) => ({ className: dayClass(day, range), pressed: day === range.from || day === range.to })}
        />
        <div className="pop-foot">
          <span className="muted small">{valid ? `${daysBetween(toRange(range))}일 동안` : "끝 날짜가 시작보다 빨라요"}</span>
          <button type="button" className="b1 sm" disabled={!valid} onClick={apply}>
            적용 <Kbd light>Enter</Kbd>
          </button>
        </div>
      </div>
    </>
  );
}
