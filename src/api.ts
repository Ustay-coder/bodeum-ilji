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

export const api = {
  appStatus: () => invoke<AppStatus>("app_status"),
  setupInit: (schoolName: string) => invoke<void>("setup_init", { schoolName }),
  importOpen: (path: string) => invoke<Opened>("import_open", { path }),
  importPreview: (mapping: Mapping, schoolYear: number) =>
    invoke<{ will_register: number }>("import_preview", { mapping, schoolYear }),
  importCommit: (mapping: Mapping, schoolYear: number) =>
    invoke<{ created: number; updated: number }>("import_commit", { mapping, schoolYear }),
  importCancel: () => invoke<void>("import_cancel"),
  studentCreate: (input: StudentInput) => invoke("student_create", { input }),
};

/** 3월 1일에 새 학년도가 시작한다 (Tech Spec L). */
export function currentSchoolYear(now = new Date()): number {
  const y = now.getFullYear();
  return now.getMonth() + 1 >= 3 ? y : y - 1;
}
