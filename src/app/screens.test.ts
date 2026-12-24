import { describe, expect, it } from "vitest";
import { STUDENTS } from "../test/backend";
import { backTarget, hasSidebar, isMenuScreen, isWizard, menuOf, recordStepOf, type MenuScreen, type Screen } from "./screens";

const REPORTED = { n: 0, step: 0 };
const history: MenuScreen = { kind: "history", studentId: 1, from: "students" };

describe("menuOf", () => {
  it.each<[Screen, string]>([
    [{ kind: "record", n: 1 }, "new"],
    [{ kind: "import", first: false }, "students"],
    [{ kind: "medimport" }, "medicines"],
    [{ kind: "transportNew" }, "transports"],
    [{ kind: "recimport", back: "record" }, "new"],
    [{ kind: "recimport", back: "logs" }, "logs"],
    [{ kind: "recimport", back: "imports" }, "settings"],
    [{ kind: "edit", id: 1, back: { kind: "logs" } }, "logs"],
    [{ kind: "edit", id: 1, back: { kind: "history", studentId: 1, from: "students" } }, "students"],
    [history, "students"],
    [{ kind: "stats" }, "stats"],
    [{ kind: "todos" }, "todos"],
    [{ kind: "trash" }, "settings"],
  ])("%o은 %s 메뉴에 있다", (screen, menu) => {
    expect(menuOf(screen)).toBe(menu);
  });
});

describe("recordStepOf", () => {
  it("상담 기록이 아니면 0이다", () => {
    expect(recordStepOf({ kind: "logs" }, { n: 0, step: 3 })).toBe(0);
  });
  it("같은 상담이 알린 단계를 쓴다", () => {
    expect(recordStepOf({ kind: "record", n: 2 }, { n: 2, step: 3 })).toBe(3);
  });
  it("새 상담은 앞 상담의 단계를 물려받지 않고 학생이 정해졌는지로 안다", () => {
    expect(recordStepOf({ kind: "record", n: 3 }, { n: 2, step: 3 })).toBe(0);
    expect(recordStepOf({ kind: "record", n: 3, students: [STUDENTS[0]] }, { n: 2, step: 3 })).toBe(1);
  });
});

it("상담 기록은 학생을 고른 뒤부터 단계 화면으로 친다", () => {
  expect(isWizard({ kind: "record", n: 0 }, REPORTED)).toBe(false);
  expect(isWizard({ kind: "record", n: 0 }, { n: 0, step: 1 })).toBe(true);
  expect(isWizard({ kind: "medimport" }, REPORTED)).toBe(true);
  expect(isWizard({ kind: "logs" }, REPORTED)).toBe(false);
});

it.each<[Screen, boolean]>([
  [{ kind: "start" }, false],
  [{ kind: "import", first: true }, false],
  [{ kind: "import", first: false }, true],
  [{ kind: "restore", path: "a.bdm", mode: "first" }, false],
  [{ kind: "record", n: 0 }, true],
  [{ kind: "edit", id: 1, back: { kind: "logs" } }, true],
  [{ kind: "help" }, true],
])("%o의 사이드바: %s", (screen, shown) => {
  expect(hasSidebar(screen)).toBe(shown);
});

it("메뉴 화면과 단계 화면을 가른다", () => {
  expect(isMenuScreen(history)).toBe(true);
  expect(isMenuScreen({ kind: "loading" })).toBe(false);
  expect(isMenuScreen({ kind: "transportNew" })).toBe(false);
});

it("돌아갈 곳은 들어온 메뉴를 따른다", () => {
  expect(backTarget(history)).toEqual({ label: "학생 명부", to: "students" });
  expect(backTarget({ kind: "history", studentId: 1, from: "logs" })).toEqual({ label: "일지 목록", to: "logs" });
  expect(backTarget({ kind: "lookups", tab: "action" })).toEqual({ label: "설정", to: "settings" });
  expect(backTarget({ kind: "logs" })).toBeNull();
});
