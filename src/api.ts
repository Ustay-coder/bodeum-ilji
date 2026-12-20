// 내부 명령(Tech Spec G) 호출. 화면은 이 함수들로만 Rust와 이야기한다.
import { Channel, invoke } from "@tauri-apps/api/core";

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
  has_records: boolean;
  school_name: string | null;
  storage_ready: boolean;
  open_error: OpenError | null;
};

export type AppError =
  | { code: "VALIDATION"; field: string }
  | { code: "DUPLICATE_STUDENT"; student_id: number }
  | { code: "NOT_FOUND" }
  | { code: "FILE_UNREADABLE" }
  | { code: "FILE_ENCRYPTED" }
  | { code: "FILE_UNWRITABLE" }
  | { code: "DUPLICATE_NAME" }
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
/** 새 학년도 명부: 작년 학생과 잇기 (FR-B07). ask = 확인 화면에서 고를 학생 */
export type LinkAsk = { key: number; student: StudentInput; candidates: Student[] };
export type ImportPreview = { has_prev_year: boolean; linked: number; fresh: number; ask: LinkAsk[]; by_grade: [number, number][] };
export type LinkChoice = { key: number; prev_id: number | null };
/** 지난 학년도 학생 바꾸기 후보 (잘못 이은 학생 바로잡기) */
export type LinkOptions = { current: Student | null; options: { student: Student; linked_to: Student | null }[] };
export type ClassCount = { grade: number; class_no: number; count: number };

/** 인쇄 첫 쪽 결재란 (FR-E05). 처음엔 켜짐, 담당·부장 */
export type Approval = { on: boolean; labels: string[] };

/** 약품 현황 (FR-H) */
export type Medicine = { id: number; name: string; unit: string; purchased: number; on_hand: number; memo: string; updated_at: number };
export type MedicineInput = { name: string; unit: string; purchased: number; on_hand: number; memo: string };
export type MedField = "name" | "unit" | "purchased" | "on_hand" | "memo";
export type MedPlan = { fresh: number; existing: number; skipped: number };
/** 엑셀 가져오기 ② 열 확인에 쓰는 열 목록 (명부·약품·기존 기록 공통) */
export type SheetOpened<K extends string> = { file_name: string; row_count: number; columns: Column[]; suggested: Record<K, number | null> };
/** 학년·반·번호·성별은 비워도 된다 (null). 이름만 필수. */
export type StudentInput = {
  school_year: number;
  grade: number | null;
  class_no: number | null;
  number: number | null;
  name: string;
  sex: Sex | null;
};

export type Student = {
  id: number;
  school_year: number;
  grade: number | null;
  class_no: number | null;
  number: number | null;
  name: string;
  sex: Sex | null;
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
export type History = { student: Student; records: RecordRow[]; past: Student[] };
export type RosterRow = { student: Student; chosung: string; count: number; last_at: number | null; last_complaint: string | null };
export type YearCount = { school_year: number; enrolled: number; inactive: number };
export type Status = Student["status"];

export type LookupKind = "category" | "action";
export type LookupItem = { id: number; name: string; active: boolean; used: number };
export type PrintRows = { items: RecordRow[]; truncated: boolean };

export type Draft = { step: number; payload: string; updated_at: number };

/** 자동 업데이트: 새 버전 정보와 설치 진행 */
export type UpdateInfo = { version: string; current_version: string; notes: string | null };
export type UpdateProgress = { kind: "downloading"; done: number; total: number | null } | { kind: "installing" };

export const api = {
  appStatus: () => invoke<AppStatus>("app_status"),
  /** 켤 때 한 번. 인터넷이 안 되거나 새 버전이 없으면 null */
  updateCheck: () => invoke<UpdateInfo | null>("update_check"),
  /** Windows에서는 성공하면 앱이 끝나고 설치 뒤 다시 켜진다 */
  updateInstall: (onProgress: (p: UpdateProgress) => void) => {
    const ch = new Channel<UpdateProgress>();
    ch.onmessage = onProgress;
    return invoke<void>("update_install", { onProgress: ch });
  },
  setupInit: (schoolName: string) => invoke<void>("setup_init", { schoolName }),
  importOpen: (path: string) => invoke<Opened>("import_open", { path }),
  importPreview: (mapping: Mapping, schoolYear: number) =>
    invoke<ImportPreview>("import_preview", { mapping, schoolYear }),
  importCommit: (mapping: Mapping, schoolYear: number, choices: LinkChoice[]) =>
    invoke<{ created: number; updated: number; linked: number }>("import_commit", { mapping, schoolYear, choices }),
  classList: (schoolYear: number) => invoke<ClassCount[]>("class_list", { schoolYear }),
  classStudents: (schoolYear: number, grade: number, classNo: number) =>
    invoke<Student[]>("class_students", { schoolYear, grade, classNo }),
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
  studentLinkOptions: (id: number) => invoke<LinkOptions>("student_link_options", { id }),
  studentRelink: (id: number, prevId: number | null) => invoke<Student>("student_relink", { id, prevId }),
  // S7 내보내기·인쇄 (UI-08). 시간대는 PC 기준으로 엑셀 일시를 쓴다
  exportXlsx: (filter: Filter, path: string) =>
    invoke<number>("export_xlsx", { filter, path, utcOffsetMin: -new Date().getTimezoneOffset() }),
  printRows: (filter: Filter) => invoke<PrintRows>("print_rows", { filter }),
  // S7 설정 (UI-09)
  lookupAll: (kind: LookupKind) => invoke<LookupItem[]>("lookup_all", { kind }),
  lookupAdd: (kind: LookupKind, name: string) => invoke<LookupItem>("lookup_add", { kind, name }),
  lookupRename: (kind: LookupKind, id: number, name: string) => invoke<LookupItem>("lookup_rename", { kind, id, name }),
  lookupSetActive: (kind: LookupKind, id: number, active: boolean) =>
    invoke<LookupItem>("lookup_set_active", { kind, id, active }),
  lookupReorder: (kind: LookupKind, ids: number[]) => invoke<LookupItem[]>("lookup_reorder", { kind, ids }),
  schoolNameSet: (name: string) => invoke<string | null>("school_name_set", { name }),
  approvalGet: () => invoke<Approval>("approval_get"),
  approvalSet: (approval: Approval) => invoke<Approval>("approval_set", { approval }),
  medicineList: () => invoke<Medicine[]>("medicine_list"),
  medicineCreate: (input: MedicineInput) => invoke<Medicine>("medicine_create", { input }),
  medicineUpdate: (id: number, input: MedicineInput) => invoke<Medicine>("medicine_update", { id, input }),
  medicineDelete: (id: number) => invoke<void>("medicine_delete", { id }),
  medicineExport: (path: string) => invoke<number>("medicine_export", { path }),
  medicineTemplate: (path: string) => invoke<void>("medicine_template", { path }),
  medImportOpen: (path: string) => invoke<SheetOpened<MedField>>("med_import_open", { path }),
  medImportPreview: (mapping: Record<MedField, number | null>) => invoke<MedPlan>("med_import_preview", { mapping }),
  medImportCommit: (mapping: Record<MedField, number | null>, replace: boolean) =>
    invoke<{ created: number; updated: number }>("med_import_commit", { mapping, replace }),
  medImportCancel: () => invoke<void>("med_import_cancel"),
  backupStatus: () => invoke<BackupStatus>("backup_status"),
  backupPlaces: () => invoke<BackupPlace[]>("backup_places"),
  backupPlaceOf: (dir: string) => invoke<BackupPlace>("backup_place_of", { dir }),
  backupRun: (dir: string, place: string, date: string) => invoke<BackupInfo>("backup_run", { dir, place, date }),
  backupEverySet: (days: number) => invoke<void>("backup_every_set", { days }),
  backupSnooze: () => invoke<void>("backup_snooze"),
  restoreInspect: (path: string) => invoke<BackupInfo>("restore_inspect", { path }),
  restoreApply: (path: string, stamp: string) => invoke<BackupInfo>("restore_apply", { path, stamp }),
  recImportOpen: (path: string) => invoke<SheetOpened<RecField>>("rec_import_open", { path }),
  recImportPreview: (mapping: Record<RecField, number | null>) =>
    invoke<RecPlan>("rec_import_preview", { mapping, tzOffset: new Date().getTimezoneOffset() }),
  recImportCommit: (mapping: Record<RecField, number | null>, addCategories: boolean, addActions: boolean) =>
    invoke<{ batch_id: number; records: number; students: number; from: number; to: number }>("rec_import_commit", {
      mapping,
      tzOffset: new Date().getTimezoneOffset(),
      addCategories,
      addActions,
    }),
  recImportCancel: () => invoke<void>("rec_import_cancel"),
  importBatches: () => invoke<ImportBatch[]>("import_batches"),
  importUndo: (id: number) => invoke<{ records: number; students: number }>("import_undo", { id }),
};

/** 기존 상담 기록 가져오기 (FR-I) */
export type RecField = "date" | "time" | "grade" | "class_no" | "number" | "name" | "category" | "complaint" | "content" | "action";
export type RecPlan = {
  total: number;
  from: number | null;
  to: number | null;
  linked: number;
  new_students: number;
  new_categories: string[];
  new_actions: string[];
  skipped: { no_date: number; no_name: number; no_content: number };
  duplicates: number;
};
export type ImportBatch = { id: number; file_name: string; record_count: number; student_count: number; created_at: number; remaining: number };

/** 백업 한 번 (FR-F). 비밀번호 없음 */
export type BackupInfo = { file_name: string; place: string; at: number; records: number; students: number; medicines: number };
export type BackupStatus = { last: BackupInfo | null; every_days: number; due: boolean; days_since: number | null };
export type BackupPlace = { dir: string; name: string; free: number | null; removable: boolean; same_disk: boolean };

/** PC 시간대 기준 그날 0시~다음날 0시 (ms) */
export function dayRange(d = new Date()): [number, number] {
  const from = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const to = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);
  return [from.getTime(), to.getTime()];
}

export const seat = (s: Pick<Student, "grade" | "class_no" | "number">) => `${s.grade}-${s.class_no}-${s.number}`;
type Seat = Pick<Student, "grade" | "class_no" | "number">;
/** "2학년 3반 15번". 빈 칸은 빼고, 모두 비면 "" */
export const seatLabel = (s: Seat) =>
  [s.grade != null && `${s.grade}학년`, s.class_no != null && `${s.class_no}반`, s.number != null && `${s.number}번`]
    .filter(Boolean)
    .join(" ");
/** 목록용 짧은 표시 "2-3-15". 다 있지 않으면 있는 것만 ("2학년", "3반"), 모두 비면 "" */
export const seatShort = (s: Seat) =>
  s.grade != null && s.class_no != null && s.number != null ? `${s.grade}-${s.class_no}-${s.number}` : seatLabel(s);
/** "2학년 3반 15번 · 여"에서 빈 것을 뺀 줄 */
export const studentMeta = (s: Seat & { sex: Sex | null }) => [seatLabel(s), sexLabel(s.sex)].filter(Boolean).join(" · ");
export const statusLabel = (s: Status) => (s === "enrolled" ? "재학" : s === "transferred" ? "전출" : "졸업");
export const sexLabel = (s: Sex | null) => (s === "F" ? "여" : s === "M" ? "남" : "");

/** 3월 1일에 새 학년도가 시작한다 (Tech Spec L). */
export function currentSchoolYear(now = new Date()): number {
  const y = now.getFullYear();
  return now.getMonth() + 1 >= 3 ? y : y - 1;
}
