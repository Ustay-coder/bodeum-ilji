// 날짜·시각 표시와 기간 계산. 모두 PC 시간대 기준 (Tech Spec T8: 화면이 날짜 경계를 계산해 넘긴다)
import { currentSchoolYear } from "./api";

export const WD = ["일", "월", "화", "수", "목", "금", "토"];
export const pad = (n: number) => String(n).padStart(2, "0");

const at0 = (y: number, m: number, d: number) => new Date(y, m, d).getTime();
export const startOfDay = (ms: number) => {
  const d = new Date(ms);
  return at0(d.getFullYear(), d.getMonth(), d.getDate());
};
export const addDays = (ms: number, n: number) => {
  const d = new Date(ms);
  return at0(d.getFullYear(), d.getMonth(), d.getDate() + n);
};

/** 10:24 */
export const hm = (ms: number) => {
  const d = new Date(ms);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
/** 오전 10:24 */
export const ampm = (ms: number) => {
  const d = new Date(ms);
  const h = d.getHours();
  return `${h < 12 ? "오전" : "오후"} ${h % 12 === 0 ? 12 : h % 12}:${pad(d.getMinutes())}`;
};
/** 12월 18일 금요일 */
export const dayTitle = (ms: number) => {
  const d = new Date(ms);
  return `${d.getMonth() + 1}월 ${d.getDate()}일 ${WD[d.getDay()]}요일`;
};
/** 12월 18일 (금) */
export const dayShort = (ms: number) => {
  const d = new Date(ms);
  return `${d.getMonth() + 1}월 ${d.getDate()}일 (${WD[d.getDay()]})`;
};
/** 12. 18. */
export const md = (ms: number) => {
  const d = new Date(ms);
  return `${d.getMonth() + 1}. ${d.getDate()}.`;
};
/** 2026-12-18 (input type=date 값) */
export const ymd = (ms: number) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
export const parseYmd = (s: string): number | null => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return null;
  const t = at0(+m[1], +m[2] - 1, +m[3]);
  return Number.isNaN(t) ? null : t;
};
export const isToday = (ms: number, now = Date.now()) => startOfDay(ms) === startOfDay(now);

/** [from, to) */
export type Range = { from: number; to: number };

export const todayRange = (now = Date.now()): Range => ({ from: startOfDay(now), to: addDays(now, 1) });
/** 이번 주: 월요일 0시 ~ 다음 월요일 0시 */
export const weekRange = (now = Date.now()): Range => {
  const d = new Date(now);
  const back = (d.getDay() + 6) % 7;
  const from = at0(d.getFullYear(), d.getMonth(), d.getDate() - back);
  return { from, to: addDays(from, 7) };
};
export const monthRange = (now = Date.now(), offset = 0): Range => {
  const d = new Date(now);
  return { from: at0(d.getFullYear(), d.getMonth() + offset, 1), to: at0(d.getFullYear(), d.getMonth() + offset + 1, 1) };
};
/** 학년도: 3월 1일 ~ 다음 해 3월 1일. 1학기 3~8월, 2학기 9월~다음 해 2월 */
export const schoolYearRange = (now = new Date()): Range => {
  const y = currentSchoolYear(now);
  return { from: at0(y, 2, 1), to: at0(y + 1, 2, 1) };
};
export const termRange = (term: 1 | 2, now = new Date()): Range => {
  const y = currentSchoolYear(now);
  return term === 1 ? { from: at0(y, 2, 1), to: at0(y, 8, 1) } : { from: at0(y, 8, 1), to: at0(y + 1, 2, 1) };
};
/** 12월 1일 ~ 18일 / 2026년 3월 1일 ~ 2027년 2월 28일 */
export const rangeLabel = (r: Range) => {
  const a = new Date(r.from);
  const b = new Date(r.to - 1);
  if (a.getFullYear() !== b.getFullYear())
    return `${a.getFullYear()}년 ${a.getMonth() + 1}월 ${a.getDate()}일 ~ ${b.getFullYear()}년 ${b.getMonth() + 1}월 ${b.getDate()}일`;
  if (a.getMonth() === b.getMonth()) return `${a.getMonth() + 1}월 ${a.getDate()}일 ~ ${b.getDate()}일`;
  return `${a.getMonth() + 1}월 ${a.getDate()}일 ~ ${b.getMonth() + 1}월 ${b.getDate()}일`;
};
export const rangeShort = (r: Range) => `${md(r.from)} ~ ${md(r.to - 1)}`;
export const daysBetween = (r: Range) => Math.round((r.to - r.from) / 86_400_000);

/** "12월 16일 오후 4:12" / "오늘 오후 3:20" */
export const whenText = (ms: number) => {
  const d = new Date(ms);
  return `${isToday(ms) ? "오늘" : `${d.getMonth() + 1}월 ${d.getDate()}일`} ${ampm(ms)}`;
};
