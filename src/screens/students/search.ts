import type { RosterRow, Student } from "../../api";

type SeatQuery = Partial<Record<"grade" | "class_no" | "number", number>>;

/** 초성으로 찾는 중인가 ("ㄱㅎㄴ") */
export const isChosung = (q: string) => /^[ㄱ-ㅎ]+$/.test(q);

/** 붙여 쓴 숫자를 자릿수로 나눈다: 2 · 23 · 231 · 2315 · 21215 (학년 한 자리, 번호는 마지막 한두 자리) */
function splitDigits(d: string): string[] | null {
  switch (d.length) {
    case 1:
      return [d];
    case 2:
    case 3:
      return [...d];
    case 4:
      return [d[0], d[1], d.slice(2)];
    case 5:
      return [d[0], d.slice(1, 3), d.slice(3)];
    default:
      return null;
  }
}

/** "2-3-15"·"2-3/15"·"2 3"·"2315"를 학년·반·번호로 읽는다. 숫자가 아니면 undefined, 읽을 수 없는 숫자면 null */
function parseSeat(raw: string): SeatQuery | null | undefined {
  const parts = raw.trim().split(/[-\s./]+/).filter(Boolean);
  if (!parts.length || !parts.every((p) => /^\d+$/.test(p))) return undefined;
  const digits = parts.length > 1 ? parts : splitDigits(parts[0]);
  if (!digits) return null;
  const [grade, class_no, number] = digits.map(Number);
  return { grade, class_no, number };
}

const isAt = (s: Student, q: SeatQuery) =>
  (q.grade === undefined || s.grade === q.grade) &&
  (q.class_no === undefined || s.class_no === q.class_no) &&
  (q.number === undefined || s.number === q.number);

/** 이름·초성·"2-3-15"·"2-3/15"(목록에 보이는 모양)·"2315" (상담 기록 ①과 같은 규칙) */
export function matches(r: RosterRow, raw: string): boolean {
  const q = raw.replace(/\s+/g, "");
  if (!q) return true;
  if (isChosung(q)) return r.chosung.includes(q);
  const seat = parseSeat(raw);
  if (seat !== undefined) return seat !== null && isAt(r.student, seat);
  return r.student.name.replace(/\s+/g, "").includes(q);
}
