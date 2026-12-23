// 일지 목록에서 고른 조건(기간·검색·필터)과, 그것을 찾는 조건·글로 바꾸는 계산
import type { Filter, Lookup } from "../../api";
import { addDays, monthRange, rangeLabel, todayRange, weekRange, type Range } from "../../time";
import type { PrintJob } from "../Print";

export type Period = "today" | "week" | "month" | "range";

/** 일지 목록 상태. 기록을 고치고 돌아와도 보던 조건이 그대로 있게 App이 들고 있다 */
export type LogsView = {
  period: Period;
  custom: Range;
  keyword: string;
  grades: number[];
  classes: number[];
  cats: number[];
  acts: number[];
};

export const NO_PICKS: Pick<LogsView, "grades" | "classes" | "cats" | "acts"> = { grades: [], classes: [], cats: [], acts: [] };

export const initialLogsView = (): LogsView => ({
  period: "today",
  custom: { from: monthRange().from, to: addDays(Date.now(), 1) },
  keyword: "",
  ...NO_PICKS,
});

export function rangeOf(v: LogsView): Range {
  switch (v.period) {
    case "today":
      return todayRange();
    case "week":
      return weekRange();
    case "month":
      return monthRange();
    case "range":
      return v.custom;
  }
}

export function periodLabel(v: LogsView): string {
  switch (v.period) {
    case "today":
      return "오늘";
    case "week":
      return "이번 주";
    case "month":
      return "이번 달";
    case "range":
      return rangeLabel(v.custom);
  }
}

/** 켠 필터 수 (검색어는 세지 않는다) */
export const countPicks = (v: LogsView) => v.grades.length + v.classes.length + v.cats.length + v.acts.length;

export const filterOf = (v: LogsView, range: Range): Filter => ({
  from: range.from,
  to: range.to,
  grades: v.grades,
  classes: v.classes,
  category_ids: v.cats,
  action_ids: v.acts,
  keyword: v.keyword.trim() || null,
});

/** 기간 말고 켠 조건: 2학년 · 3반 · 감염병 · ‘두통’ */
function conditionParts(v: LogsView, cats: Lookup[], acts: Lookup[]): string[] {
  const parts = [
    ...v.grades.map((g) => `${g}학년`),
    ...v.classes.map((c) => `${c}반`),
    ...cats.filter((c) => v.cats.includes(c.id)).map((c) => c.name),
    ...acts.filter((a) => v.acts.includes(a.id)).map((a) => a.name),
  ];
  if (v.keyword.trim()) parts.push(`‘${v.keyword.trim()}’`);
  return parts;
}

/** 켠 조건 설명: "오늘 · 2학년 · 감염병 · ‘두통’ 조건으로 찾았어요" */
export const describeView = (v: LogsView, cats: Lookup[], acts: Lookup[]) =>
  `${[periodLabel(v), ...conditionParts(v, cats, acts)].join(" · ")} 조건으로 찾았어요`;

/** 내보내기·인쇄에 넘길 지금 조건. filter는 화면의 결과를 부른 바로 그 조건 */
export function printJobOf(v: LogsView, filter: Filter, lookups: { cats: Lookup[]; acts: Lookup[] }, total: number): PrintJob {
  const range = { from: filter.from, to: filter.to };
  const short = periodLabel(v);
  return {
    filter,
    range,
    periodShort: short,
    periodText: v.period === "range" ? short : `${short} (${rangeLabel(range)})`,
    conditions: conditionParts(v, lookups.cats, lookups.acts).join(" · ") || null,
    total,
  };
}
