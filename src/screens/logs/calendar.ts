// 기간 선택 달력의 날짜 계산. 날짜는 모두 PC 시간대 그날 0시(ms)

/** 고르는 중인 기간. to는 끝 날짜 그날(포함) */
export type DayRange = { from: number; to: number };
export type Picking = "from" | "to";

/** 그 날이 든 달의 1일. shift로 앞뒤 달 */
export function monthStart(ms: number, shift = 0): number {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth() + shift, 1).getTime();
}

/** 일요일부터 시작하는 달력 칸. 1일 앞의 빈 칸은 null */
export function monthCells(month: number): (number | null)[] {
  const d = new Date(month);
  const blanks = new Date(d.getFullYear(), d.getMonth(), 1).getDay();
  const days = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  return [
    ...Array.from({ length: blanks }, () => null),
    ...Array.from({ length: days }, (_, i) => new Date(d.getFullYear(), d.getMonth(), i + 1).getTime()),
  ];
}

/** 달력의 날을 누름: 처음 누르면 시작, 다음에 누르면 끝. 시작보다 앞을 누르면 거기서 다시 시작한다 */
export function pickDay(range: DayRange, picking: Picking, day: number): { range: DayRange; picking: Picking } {
  if (picking === "from" || day < range.from) return { range: { from: day, to: Math.max(range.to, day) }, picking: "to" };
  return { range: { ...range, to: day }, picking: "from" };
}

/** 달력 한 칸의 모양: 기간 안(in), 양 끝(end·s·e), 일요일(w0)·토요일(w6) */
export function dayClass(day: number, { from, to }: DayRange): string {
  const weekday = new Date(day).getDay();
  const classes: [string, boolean][] = [
    ["in", day >= from && day <= to],
    ["end", day === from || day === to],
    ["s", day === from],
    ["e", day === to],
    ["w0", weekday === 0],
    ["w6", weekday === 6],
  ];
  return ["cd", ...classes.filter(([, on]) => on).map(([name]) => name)].join(" ");
}
