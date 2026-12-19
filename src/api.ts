// 내부 명령(Tech Spec G) 호출. 화면은 이 함수들로만 Rust와 이야기한다.
import { invoke } from "@tauri-apps/api/core";

export type OpenError =
  | "DB_OTHER_ACCOUNT"
  | "KEY_MISSING"
  | "DB_MISSING"
  | "DB_UNREADABLE"
  | "DB_NEWER_VERSION"
  | "STORAGE"
  | "UNSUPPORTED";

export type AppStatus = {
  version: string;
  initialized: boolean;
  has_students: boolean;
  school_name: string | null;
  storage_ready: boolean;
  open_error: OpenError | null;
};

export type AppError =
  | { code: "VALIDATION"; field: string }
  | { code: "DUPLICATE_STUDENT"; student_id: number }
  | { code: "NOT_FOUND" }
  | { code: "FILE_UNREADABLE" }
  | { code: "NO_IMPORT" }
  | { code: "NOT_READY" }
  | { code: "STORAGE" };

export function isAppError(e: unknown): e is AppError {
  return typeof e === "object" && e !== null && "code" in e;
}

export type Field = "grade" | "class_no" | "number" | "name" | "sex";
export type Mapping = Record<Field, number | null>;

export type Column = { index: number; letter: string; header: string; samples: string[] };
export type Opened = { file_name: string; row_count: number; columns: Column[]; suggested: Mapping };

export type Sex = "F" | "M";
export type StudentInput = {
  school_year: number;
  grade: number;
  class_no: number;
  number: number;
  name: string;
  sex: Sex;
};

export type Student = {
  id: number;
  school_year: number;
  grade: number;
  class_no: number;
  number: number;
  name: string;
  sex: Sex;
  status: "enrolled" | "transferred" | "graduated";
};

export type Lookup = { id: number; name: string };

export type NewRecord = {
  student_ids: number[];
  occurred_at: number;
  category_ids: number[];
  chief_complaint: string | null;
  body: string;
  action_ids: number[];
  action_memo: string | null;
};

export type RecordRow = {
  id: number;
  occurred_at: number;
  student: Student;
  categories: string[];
  category_ids: number[];
  chief_complaint: string | null;
  body: string;
  actions: string[];
  action_ids: number[];
  action_memo: string | null;
  created_at: number;
  updated_at: number;
  deleted_at: number | null;
};

export type Filter = {
  from: number;
  to: number;
  grades: number[];
  classes: number[];
  category_ids: number[];
  action_ids: number[];
  keyword: string | null;
};
export type CategoryCount = { id: number; name: string; count: number };
export type SearchResult = { items: RecordRow[]; total: number; by_category: CategoryCount[]; truncated: boolean };
export type RecordEdit = Omit<NewRecord, "student_ids">;
export type History = { student: Student; records: RecordRow[] };
export type RosterRow = { student: Student; chosung: string; count: number; last_at: number | null; last_complaint: string | null };
export type YearCount = { school_year: number; enrolled: number; inactive: number };
export type Status = Student["status"];

export type Draft = { step: number; payload: string; updated_at: number };

export const api = {
  appStatus: () => invoke<AppStatus>("app_status"),
  setupInit: (schoolName: string) => invoke<void>("setup_init", { schoolName }),
  importOpen: (path: string) => invoke<Opened>("import_open", { path }),
  importPreview: (mapping: Mapping, schoolYear: number) =>
    invoke<{ will_register: number; by_grade: number[] }>("import_preview", { mapping, schoolYear }),
  importCommit: (mapping: Mapping, schoolYear: number) =>
    invoke<{ created: number; updated: number }>("import_commit", { mapping, schoolYear }),
  importCancel: () => invoke<void>("import_cancel"),
  studentCreate: (input: StudentInput) => invoke<Student>("student_create", { input }),
  onboardingDone: () => invoke<void>("onboarding_done"),
  studentSearch: (q: string) => invoke<Student[]>("student_search", { q, schoolYear: currentSchoolYear() }),
  studentsGet: (ids: number[]) => invoke<Student[]>("students_get", { ids }),
  lookupList: (kind: "category" | "action") => invoke<Lookup[]>("lookup_list", { kind }),
  recordCreate: (input: NewRecord) =>
    invoke<{ record_ids: number[]; group_id: string | null }>("record_create", { input }),
  recordListRange: (from: number, to: number) => invoke<RecordRow[]>("record_list_range", { from, to }),
  draftGet: () => invoke<Draft | null>("draft_get"),
  draftSave: (step: number, payload: string) => invoke<void>("draft_save", { step, payload }),
  draftClear: () => invoke<void>("draft_clear"),
  recordSearch: (filter: Filter) => invoke<SearchResult>("record_search", { filter }),
  recordGet: (id: number) => invoke<RecordRow>("record_get", { id }),
  recordUpdate: (id: number, input: RecordEdit) => invoke<RecordRow>("record_update", { id, input }),
  recordDelete: (id: number) => invoke<void>("record_delete", { id }),
  recordRestore: (id: number) => invoke<void>("record_restore", { id }),
  trashList: () => invoke<RecordRow[]>("trash_list"),
  studentHistory: (studentId: number) => invoke<History>("student_history", { studentId }),
  studentRoster: (schoolYear: number, inactive: boolean) =>
    invoke<RosterRow[]>("student_roster", { schoolYear, inactive }),
  schoolYears: () => invoke<YearCount[]>("school_years"),
  studentUpdate: (id: number, input: StudentInput) => invoke<Student>("student_update", { id, input }),
  studentSetStatus: (id: number, status: Status) => invoke<Student>("student_set_status", { id, status }),
};

/** PC 시간대 기준 그날 0시~다음날 0시 (ms) */
export function dayRange(d = new Date()): [number, number] {
  const from = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const to = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);
  return [from.getTime(), to.getTime()];
}

export const seat = (s: Pick<Student, "grade" | "class_no" | "number">) => `${s.grade}-${s.class_no}-${s.number}`;
export const seatLabel = (s: Pick<Student, "grade" | "class_no" | "number">) => `${s.grade}학년 ${s.class_no}반 ${s.number}번`;
export const statusLabel = (s: Status) => (s === "enrolled" ? "재학" : s === "transferred" ? "전출" : "졸업");
export const sexLabel = (s: Sex) => (s === "F" ? "여" : "남");

/** 3월 1일에 새 학년도가 시작한다 (Tech Spec L). */
export function currentSchoolYear(now = new Date()): number {
  const y = now.getFullYear();
  return now.getMonth() + 1 >= 3 ? y : y - 1;
}
