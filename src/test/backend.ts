// 테스트에서 Rust 쪽 내부 명령을 대신한다. 이름과 기록은 모두 지어낸 것이다.
import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import {
  currentSchoolYear,
  ymd,
  type AppStatus,
  type BackupInfo,
  type BackupStatus,
  type Lookup,
  type Medicine,
  type MedSettings,
  type RecordRow,
  type Student,
  type Transport,
} from "../api";

const NOW = Date.now();
const DAY = 86_400_000;

export const STUDENTS: Student[] = ["가상하늘", "가상바다", "가상구름"].map((name, i) => ({
  id: i + 1,
  school_year: currentSchoolYear(),
  grade: 2,
  class_no: 3,
  number: i + 1,
  name,
  sex: "F",
  status: "enrolled",
}));
const CATEGORIES: Lookup[] = [{ id: 1, name: "신체 증상" }];
const ACTIONS: Lookup[] = [{ id: 1, name: "보건실 안정" }];

export const RECORD: RecordRow = {
  id: 7,
  occurred_at: NOW,
  student: STUDENTS[0],
  categories: ["신체 증상"],
  category_ids: [1],
  chief_complaint: "두통",
  body: "보건실에서 쉬었어요",
  actions: ["보건실 안정"],
  action_ids: [1],
  action_memo: null,
  created_at: NOW,
  updated_at: NOW,
  deleted_at: null,
};

/** 오늘부터 days일 뒤가 유통기한인 약품 */
export const medicine = (id: number, name: string, days: number): Medicine => ({
  id,
  name,
  unit: "개",
  purchased: 10,
  on_hand: 5,
  memo: "",
  expires_on: ymd(new Date(NOW + days * DAY)),
  updated_at: NOW,
});
export const MED_SETTINGS: MedSettings = { expiry_days: 30, snoozed_on: null, drug_site: "druginfo" };

export const STATUS: AppStatus = {
  version: "9.9.9",
  initialized: true,
  has_students: true,
  has_records: true,
  school_name: "가상초등학교",
  storage_ready: true,
  open_error: null,
};
export const BACKUP: BackupInfo = { file_name: "가상.bdm", place: "USB", at: NOW, records: 12, students: 3, medicines: 0 };
export const NO_BACKUP_DUE: BackupStatus = { last: null, every_days: 7, due: false, days_since: null, auto_on: false };
const TRANSPORT: Transport = {
  id: 5,
  occurred_at: NOW,
  student_id: 1,
  student_name: "가상하늘",
  grade: 2,
  class_no: 3,
  symptom: "손목 부음",
  first_aid: "",
  hospital: "",
  method: "",
  result: "",
  created_at: NOW,
  updated_at: NOW,
};

const sheet = (fields: string[], required: string[]) => ({
  file_name: "가상.xlsx",
  row_count: 2,
  columns: required.map((_, index) => ({ index, letter: "AB"[index], header: `열${index}`, samples: ["가상하늘"] })),
  suggested: Object.fromEntries(fields.map((f) => [f, required.includes(f) ? required.indexOf(f) : null])),
});

type Handler = (args: Record<string, unknown>) => unknown;
export type Handlers = Record<string, Handler>;

const DEFAULTS: Handlers = {
  app_status: () => STATUS,
  update_check: () => null,
  backup_status: () => NO_BACKUP_DUE,
  backup_places: () => [{ dir: "E:/", name: "USB", free: 1e10, removable: true, same_disk: false }],
  backup_run: () => BACKUP,
  auto_backup_status: () => null,
  auto_backup_run: () => null,
  restore_inspect: () => BACKUP,
  restore_apply: () => BACKUP,
  med_settings_get: () => MED_SETTINGS,
  medicine_list: () => [],
  med_import_open: () => sheet(["name", "unit", "purchased", "on_hand", "memo", "expires"], ["name"]),
  med_import_preview: () => ({ fresh: 2, existing: 1, skipped: 0, bad_expiry: 0 }),
  med_import_commit: () => ({ created: 2, updated: 1 }),
  class_list: () => [{ grade: 2, class_no: 3, count: STUDENTS.length }],
  class_students: () => STUDENTS,
  student_search: () => STUDENTS,
  students_get: ({ ids }) => STUDENTS.filter((s) => Array.isArray(ids) && ids.includes(s.id)),
  student_roster: () => STUDENTS.map((student) => ({ student, chosung: "ㄱㅅ", count: 1, last_at: NOW, last_complaint: "두통" })),
  student_history: () => ({ student: STUDENTS[0], records: [RECORD], past: [] }),
  school_years: () => [{ school_year: currentSchoolYear(), enrolled: STUDENTS.length, inactive: 0 }],
  import_open: () => sheet(["grade", "class_no", "number", "name", "sex"], ["name"]),
  import_preview: () => ({ has_prev_year: false, linked: 0, fresh: 3, ask: [], by_grade: [[2, 3]] }),
  import_commit: () => ({ created: 3, updated: 0, linked: 0 }),
  lookup_list: ({ kind }) => (kind === "category" ? CATEGORIES : ACTIONS),
  lookup_all: () => [{ id: 1, name: "신체 증상", active: true, used: 1 }],
  draft_get: () => null,
  record_create: () => ({ record_ids: [RECORD.id], group_id: null }),
  record_search: () => ({ items: [RECORD], total: 1, by_category: [{ id: 1, name: "신체 증상", count: 1 }], truncated: false }),
  record_list_range: () => [RECORD],
  record_get: () => RECORD,
  record_update: () => RECORD,
  print_rows: () => ({ items: [RECORD], truncated: false }),
  rec_import_open: () => sheet(["date", "time", "grade", "class_no", "number", "name", "category", "complaint", "content", "action"], ["date", "name"]),
  rec_import_preview: () => ({
    total: 4,
    from: NOW - DAY,
    to: NOW,
    linked: 3,
    new_students: 1,
    new_categories: [],
    new_actions: [],
    skipped: { no_date: 0, no_name: 0, no_content: 0 },
    duplicates: 0,
  }),
  rec_import_commit: () => ({ batch_id: 1, records: 4, students: 1, from: NOW - DAY, to: NOW }),
  import_batches: () => [],
  todo_list: () => [],
  transport_list: () => [TRANSPORT],
  transport_create: () => TRANSPORT,
  trash_list: () => [],
  stats_get: () => ({ records: 0, students: 0, transports: 0, by_category: [], by_action: [], by_class: [] }),
  approval_get: () => ({ on: true, labels: ["담당", "부장"] }),
  support_info: () => ({ email: "help@example.invalid", kakao: false }),
  "plugin:dialog|open": () => "C:/가상.xlsx",
};

/** 내부 명령을 흉내 내기 시작한다. 돌려주는 목록에 불린 명령 이름이 차례로 쌓인다 */
export function startBackend(overrides: Handlers = {}): string[] {
  const calls: string[] = [];
  const handlers = { ...DEFAULTS, ...overrides };
  mockWindows("main");
  mockIPC((cmd, args) => {
    calls.push(cmd);
    return handlers[cmd]?.({ ...args }) ?? null;
  });
  return calls;
}

export const failing: Handler = () => {
  throw { code: "STORAGE" };
};
