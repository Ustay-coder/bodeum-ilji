import type { Sex, Status, Student, StudentInput } from "../../api";

/** 입력 칸의 값. 학년·반·번호·성별은 비워도 된다 (PRD v0.4: 명부 없이 추가한 학생) */
export type StudentDraft = { name: string; grade: string; class_no: string; number: string; sex: Sex | null; status: Status };

const str = (v: number | null | undefined) => (v == null ? "" : String(v));
const num = (v: string) => (v === "" ? null : +v);

export const toDraft = (s?: Student): StudentDraft => ({
  name: s?.name ?? "",
  grade: str(s?.grade),
  class_no: str(s?.class_no),
  number: str(s?.number),
  sex: s?.sex ?? null,
  status: s?.status ?? "enrolled",
});

/** 저장할 수 없으면 그 까닭, 괜찮으면 null */
export function checkDraft(d: StudentDraft): string | null {
  const emptyOrWithin = (v: string, lo: number, hi: number) => v === "" || (/^\d+$/.test(v) && +v >= lo && +v <= hi);
  if (!d.name.trim()) return "이름을 넣어 주세요.";
  if (!emptyOrWithin(d.grade, 1, 6)) return "학년은 1~6 사이로 넣어 주세요.";
  if (!emptyOrWithin(d.class_no, 1, 30)) return "반은 1~30 사이로 넣어 주세요.";
  if (!emptyOrWithin(d.number, 1, 99)) return "번호는 1~99 사이로 넣어 주세요.";
  return null;
}

export const toInput = (d: StudentDraft, schoolYear: number): StudentInput => ({
  school_year: schoolYear,
  grade: num(d.grade),
  class_no: num(d.class_no),
  number: num(d.number),
  name: d.name.trim(),
  sex: d.sex,
});
