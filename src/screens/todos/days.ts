// 할 일을 날짜로 가르고 세는 계산. 날짜는 모두 PC 시간대의 "YYYY-MM-DD"라 글자 비교가 곧 날짜 비교다.
import type { Todo, TodoRange } from "../../api";
import { addDays, dayTitle, parseYmd, startOfDay, ymd } from "../../time";
import { monthStart } from "../logs/calendar";

/** "다가오는 할 일"에 보이는 날수 */
export const SOON_DAYS = 7;

/** "YYYY-MM-DD" → 그날 0시. 앱이 만든 날짜만 들어오므로 못 읽는 일은 없지만, 그러면 오늘로 본다 */
export const dayMs = (day: string) => parseYmd(day) ?? startOfDay(Date.now());
export const soonUntil = (today: string) => ymd(addDays(dayMs(today), SOON_DAYS));
export const leftCount = (todos: Todo[]) => todos.filter((t) => t.done_at === null).length;

/** 달력에 보이는 달과 오늘 둘레를 함께 읽는 범위 */
export function todoRange(month: number, today: string): TodoRange {
  return {
    from: ymd(month),
    to: ymd(addDays(monthStart(month, 1), -1)),
    today,
    soon: soonUntil(today),
    done_since: dayMs(today),
  };
}

/** 지난 할 일은 안 한 것과 오늘 막 체크한 것만. 다가오는 할 일은 7일 안 */
export function splitTodos(todos: Todo[], today: string): { past: Todo[]; soon: Todo[] } {
  const since = dayMs(today);
  const until = soonUntil(today);
  return {
    past: todos.filter((t) => t.due_on < today && (t.done_at === null || t.done_at >= since)),
    soon: todos.filter((t) => t.due_on > today && t.due_on <= until),
  };
}

export const onDay = (todos: Todo[], day: string) => todos.filter((t) => t.due_on === day);

/** "3월 10일 수요일 · 4개 중 2개 했어요" */
export function dayLine(day: string, todos: Todo[]): string {
  const done = todos.length - leftCount(todos);
  const progress = done === 0 ? `할 일 ${todos.length}개` : done === todos.length ? "모두 했어요" : `${todos.length}개 중 ${done}개 했어요`;
  return todos.length === 0 ? dayTitle(dayMs(day)) : `${dayTitle(dayMs(day))} · ${progress}`;
}
