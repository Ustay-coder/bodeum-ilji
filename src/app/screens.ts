// 앱이 지금 어느 화면에 있는지와, 화면만 보고 정해지는 것들 (메뉴 표시, 사이드바 접힘). 상태나 I/O는 없다.
import type { LookupKind, Student } from "../api";
import type { Page } from "../components/Shell";
import type { NavPage } from "../components/Sidebar";
import type { RestoreMode } from "../screens/Backup";
import type { PrintJob } from "../screens/Print";

/** 엑셀에서 약품을 가져온 결과 */
export type ImportedMedicines = { created: number; updated: number };

export type HistoryScreen = { kind: "history"; studentId: number; from: "logs" | "students" };

/**
 * 메뉴와 윗줄이 있는 화면. 목록에 덧붙는 값(year·soonOnly·imported·landed)은 그 화면에 들어온 까닭이고,
 * 다른 화면으로 가면 화면과 함께 잊힌다.
 */
export type MenuScreen =
  | { kind: "todos" }
  | { kind: "logs" }
  /** year: 명부를 막 가져왔으면 그 학년도로 연다 */
  | { kind: "students"; year?: number }
  /** soonOnly: 유통기한 알림 줄에서 왔을 때. imported: 가져온 줄을 빛낸다 */
  | { kind: "medicines"; soonOnly?: boolean; imported?: ImportedMedicines }
  /** landed: 막 저장한 후송 기록. 그 줄을 빛낸다 */
  | { kind: "transports"; landed?: number }
  | { kind: "stats" }
  | { kind: "settings" }
  | HistoryScreen
  | { kind: "trash" }
  | { kind: "lookups"; tab: LookupKind }
  | { kind: "approval" }
  | { kind: "backup" }
  | { kind: "imports" }
  | { kind: "help" };

/** 한 가지 일을 끝까지 하는 화면. 스스로 닫거나 저장하고 나간다 */
export type FlowScreen =
  | { kind: "start" }
  | { kind: "import"; first: boolean }
  /** n: 어느 상담인지. 번호가 바뀌면 빈 상담으로 새로 시작한다 */
  | { kind: "record"; n: number; students?: Student[]; intro?: boolean }
  /** back: 고치기를 닫으면 돌아갈 곳 */
  | { kind: "edit"; id: number; back: { kind: "logs" } | HistoryScreen }
  | { kind: "recimport"; back: "settings" | "imports" | "record" | "logs" }
  | { kind: "restore"; path: string; mode: RestoreMode }
  | { kind: "print"; job: PrintJob }
  | { kind: "medimport" }
  | { kind: "transportNew" };

export type Screen = { kind: "loading" } | MenuScreen | FlowScreen;
export type ScreenOf<K extends Screen["kind"]> = Extract<Screen, { kind: K }>;

/** 표로 두어, 메뉴 화면을 더하고 여기에 빠뜨리면 타입 검사가 잡는다 */
const MENU_KINDS: Record<MenuScreen["kind"], true> = {
  todos: true,
  logs: true,
  students: true,
  medicines: true,
  transports: true,
  stats: true,
  settings: true,
  history: true,
  trash: true,
  lookups: true,
  approval: true,
  backup: true,
  imports: true,
  help: true,
};

/** 사이드바가 저절로 접히는 단계 화면 (12-23 김지안). 상담 기록은 학생을 고른 뒤(②)부터라 따로 본다 */
const WIZARD_KINDS: ReadonlySet<Screen["kind"]> = new Set(["import", "edit", "recimport", "medimport", "transportNew"]);

export const isMenuScreen = (s: Screen): s is MenuScreen => s.kind in MENU_KINDS;

/** 상담 기록이 알려 온 단계. n은 어느 상담의 단계인지 */
export type RecordStep = { n: number; step: number };

/** 상담 기록의 지금 단계. 새 상담이 아직 단계를 알리기 전이면 학생이 정해졌는지로 안다 */
export function recordStepOf(screen: Screen, reported: RecordStep): number {
  if (screen.kind !== "record") return 0;
  if (reported.n === screen.n) return reported.step;
  return screen.students?.length ? 1 : 0;
}

export const isWizard = (screen: Screen, reported: RecordStep): boolean =>
  WIZARD_KINDS.has(screen.kind) || recordStepOf(screen, reported) > 0;

/** 처음 실행의 시작·명부 화면, 복원, 인쇄에는 사이드바가 없다 */
export function hasSidebar(screen: Screen): boolean {
  if (screen.kind === "import") return !screen.first;
  return isMenuScreen(screen) || screen.kind === "record" || WIZARD_KINDS.has(screen.kind);
}

const RECIMPORT_MENU: Record<ScreenOf<"recimport">["back"], NavPage> = {
  record: "new",
  logs: "logs",
  settings: "settings",
  imports: "settings",
};

/** 사이드바에서 지금 자리로 표시할 메뉴 */
export function menuOf(screen: Screen): NavPage {
  switch (screen.kind) {
    case "record":
      return "new";
    case "import":
      return "students";
    case "medimport":
      return "medicines";
    case "transportNew":
      return "transports";
    case "recimport":
      return RECIMPORT_MENU[screen.back];
    case "edit":
      return menuOf(screen.back);
    case "history":
      return screen.from;
    case "todos":
    case "logs":
    case "students":
    case "medicines":
    case "transports":
    case "stats":
      return screen.kind;
    default:
      return "settings";
  }
}

/** 윗줄 왼쪽 "← 돌아갈 곳". 메뉴에 바로 있는 화면이면 null */
export function backTarget(screen: MenuScreen): { label: string; to: Page } | null {
  switch (screen.kind) {
    case "history":
      return { label: screen.from === "students" ? "학생 명부" : "일지 목록", to: screen.from };
    case "trash":
    case "lookups":
    case "approval":
    case "backup":
    case "imports":
    case "help":
      return { label: "설정", to: "settings" };
    default:
      return null;
  }
}
