// 읽지 못한 것이 "없는 것"처럼 보이거나 쓰던 것을 지우지 않는지 본다. 실패는 모두 알려야 한다
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import App from "./App";
import { currentSchoolYear, type Draft } from "./api";
import { DIALOG_FAILED } from "./pickPath";
import { button, clickOn, currentMenu, heading, openApp, openMenu, pickSheet, pickStudent, press, toast, type } from "./test/app";
import { failing, RECORD, STATUS, STUDENTS, startBackend, type Handlers } from "./test/backend";

const HELD: Draft = { step: 4, payload: JSON.stringify({ v: 1, studentIds: [2], body: "먼저 쓰던 상담" }), updated_at: Date.now() };
/** 처음 times번은 실패하고 그 뒤로는 value를 준다 */
const failsFirst = (times: number, value: unknown) => {
  let left = times;
  return () => (left-- > 0 ? failing({}) : value);
};
const openSettings = async (handlers: Handlers = {}) => {
  const calls = await openApp(handlers);
  openMenu("설정");
  await heading("설정");
  return calls;
};

describe("쓰다 만 상담을 읽지 못했을 때", () => {
  it("다시 읽어서 이어 쓸지 묻고, 정하기 전에는 덮어쓰지 않는다", async () => {
    const calls = await openApp({ draft_get: failsFirst(1, HELD) });
    await pickStudent();
    await screen.findByText("쓰던 상담이 있어요");
    expect(calls).not.toContain("draft_save");
  });

  it("끝내 못 읽으면 저장하지 않고, 나갈 때 임시 저장하지 못했다고 알린다", async () => {
    const calls = await openApp({ draft_get: failing });
    await pickStudent();
    await screen.findByText("신체 증상");
    openMenu("통계");
    await screen.findByText("임시 저장하지 못했어요");
    expect(calls).not.toContain("draft_save");
  });

  it("저장할 때에야 읽히면 상담을 저장하기 전에 먼저 정하게 한다", async () => {
    let readable = false;
    const calls = await openApp({ draft_get: () => (readable ? HELD : failing({})) });
    await pickStudent();
    fireEvent.click(await screen.findByText("신체 증상"));
    await press(/^다음/);
    await type("주호소", "두통");
    await press(/^다음/);
    await type("상담 내용", "쉬었어요");
    await press(/^다음/);
    await heading("어떻게 조치했나요?");
    await press(/^(다음|건너뛰기)/);
    const save = await button(/저장/);
    readable = true;
    fireEvent.click(save);
    await screen.findByText("쓰던 상담이 있어요");
    expect(calls).not.toContain("record_create");
  });
});

describe("상담할 학생 고르기", () => {
  it("찾지 못한 것과 찾다가 실패한 것을 구분하고, 실패하면 새 학생 추가를 권하지 않는다", async () => {
    let search = failing;
    await openApp({ student_search: (args) => search(args) });
    await type("학생 찾기", "가상하늘");
    await screen.findByText(/학생을 찾는 중 문제가 생겼어요/);
    expect(screen.queryByText(/새 학생으로 추가/)).toBeNull();
    search = () => STUDENTS;
    await type("학생 찾기", "가상하");
    await screen.findByText(/찾은 학생 3명/);
    expect(screen.queryByText(/학생을 찾는 중 문제가 생겼어요/)).toBeNull();
  });

  it("반 학생을 못 읽으면 알린다", async () => {
    await openApp({ class_students: failing });
    await screen.findByText(/이 반 학생을 불러오지 못했어요/);
  });
});

describe("못 읽은 값", () => {
  it("결재란 설정을 못 읽으면 결재란 없이 인쇄된다고 알린다", async () => {
    await openApp({ approval_get: failing, print_rows: () => ({ items: [RECORD], truncated: false }) });
    openMenu("일지 목록");
    await press(/내보내기/);
    fireEvent.click(await screen.findByRole("radio", { name: /인쇄/ }));
    await press(/미리보기/);
    await screen.findByText(/결재란 없이 인쇄돼요/);
  });

  it("지난 학년도 이력을 못 읽으면 이어진 학생이 없다고 하지 않는다", async () => {
    await openApp({ student_history: failing });
    openMenu("학생 명부");
    fireEvent.click(await button(/가상하늘/));
    const panel = within(await screen.findByRole("dialog", { name: "학생" }));
    await panel.findByText("불러오지 못했어요");
    expect(panel.queryByText("이어진 학생 없음")).toBeNull();
  });

  it("통계에서 지난 학년도를 못 읽으면 학년도 메뉴에서 알린다", async () => {
    await openApp({ school_years: failing });
    openMenu("통계");
    await press(new RegExp(`${currentSchoolYear()}학년도`));
    await screen.findByText("지난 학년도를 불러오지 못했어요");
  });

  it("가져온 이력을 못 읽으면 이력 화면을 열어 알린다", async () => {
    await openSettings({ import_batches: failing });
    fireEvent.click(await screen.findByText("기존 기록 가져오기", { selector: ".setrow .t" }));
    await screen.findByText(/가져온 기록 목록을 불러오지 못했어요/);
    expect(screen.queryByText("아직 가져온 기록이 없어요")).toBeNull();
  });
});

describe("지운 기록을 되돌리지 못하면 휴지통에 남았다고 알린다", () => {
  const deleteAndUndo = async (row: string) => {
    await waitFor(() => clickOn(row));
    await press(/삭제/);
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "삭제" }));
    await press(/되돌리기/);
    await toast("기록을 되돌리지 못했어요");
  };

  it("일지 목록에서", async () => {
    await openApp({ record_restore: failing });
    openMenu("일지 목록");
    await deleteAndUndo(".lr");
  });

  it("학생 상담 이력에서", async () => {
    await openApp({ record_restore: failing });
    openMenu("학생 명부");
    fireEvent.click(await button(/가상하늘/));
    await press(/상담 이력 보기/);
    await deleteAndUndo(".hrow");
  });
});

describe("12~2월 명부 등록", () => {
  afterEach(() => vi.useRealTimers());

  it("등록된 명부를 못 읽으면 학년도를 직접 고를 때까지 등록할 수 없다", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(2027, 0, 15) });
    await openApp({ school_years: failing });
    openMenu("학생 명부");
    await press(/학생 추가/);
    fireEvent.click(await screen.findByText(/엑셀/, { selector: "[role=menuitem] *, [role=menuitem]" }));
    await pickSheet();
    await screen.findByText(/학년도를 직접 골라 주세요/);
    expect((await button(/3명 등록/)).hasAttribute("disabled")).toBe(true);
    await press(/네, 2027학년도/);
    await waitFor(async () => expect((await button(/3명 등록/)).hasAttribute("disabled")).toBe(false));
  });
});

describe("파일 창이 열리지 않으면 알린다", () => {
  const NO_OPEN: Handlers = { "plugin:dialog|open": failing };
  const NO_SAVE: Handlers = { "plugin:dialog|save": failing };

  it("처음 화면과 설정의 백업 파일 고르기", async () => {
    await openSettings(NO_OPEN);
    fireEvent.click(await screen.findByText("자료 백업", { selector: ".setrow .t" }));
    await press(/복원|되살리기|백업 파일/);
    await toast(DIALOG_FAILED);
  });

  it("기록이 안 열리는 화면의 백업 파일 고르기", async () => {
    startBackend({ ...NO_OPEN, app_status: () => ({ ...STATUS, open_error: "KEY_MISSING", storage_ready: false }) });
    render(<App />);
    await press("백업 파일 고르기");
    await screen.findByText(DIALOG_FAILED);
  });

  it("학생 명부 엑셀 고르기", async () => {
    await openApp(NO_OPEN);
    openMenu("학생 명부");
    await press(/학생 추가/);
    fireEvent.click(await screen.findByText(/엑셀/, { selector: "[role=menuitem] *, [role=menuitem]" }));
    await waitFor(() => clickOn(".drop"));
    await screen.findByText(DIALOG_FAILED);
  });

  it("약품 서식 파일을 저장할 곳 고르기", async () => {
    const calls = await openApp(NO_SAVE);
    openMenu("약품 현황");
    await press(/약품 추가/);
    fireEvent.click(await screen.findByRole("menuitem", { name: /엑셀로 가져오기/ }));
    await press("서식 파일 받기");
    await screen.findByText(DIALOG_FAILED);
    expect(calls).not.toContain("medicine_template");
  });

  it("기존 기록 엑셀 고르기", async () => {
    await openApp({ ...NO_OPEN, app_status: () => ({ ...STATUS, has_records: false }) });
    await press(/엑셀에서 가져오기/);
    await waitFor(() => clickOn(".drop"));
    await screen.findByText(DIALOG_FAILED);
  });

  it("백업할 폴더 고르기", async () => {
    await openSettings(NO_OPEN);
    fireEvent.click(await screen.findByText("자료 백업", { selector: ".setrow .t" }));
    await press("지금 백업하기");
    await press(/다른 곳 고르기/);
    await screen.findByText(DIALOG_FAILED);
  });

  it("엑셀로 저장할 곳 고르기", async () => {
    const calls = await openApp(NO_SAVE);
    openMenu("통계");
    await press(/엑셀/);
    await toast(DIALOG_FAILED);
    expect(calls).not.toContain("stats_export");
    expect(currentMenu()).toContain("통계");
  });
});
