// 화면 사이를 오가는 앱 전체 동작. 각 화면 안의 일이 아니라, 끝낸 뒤 어디로 가고 무엇을 알리는지를 본다.
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { button, clickOn, currentMenu, heading, isFolded, key, openApp, openMenu, pickStudent, press, toast, type } from "./test/app";
import { NO_BACKUP_DUE, failing, MED_SETTINGS, medicine, type Handlers } from "./test/backend";

describe("상담 기록", () => {
  async function writeRecord() {
    await pickStudent();
    fireEvent.click(await screen.findByText("신체 증상"));
    expect(isFolded()).toBe(true);
    await press(/^다음/);
    await type("주호소", "두통");
    await press(/^다음/);
    await type("상담 내용", "쉬었어요");
    await press(/^다음/);
    await heading("어떻게 조치했나요?");
    await press(/^(다음|건너뛰기)/);
    await press(/저장/);
  }

  it("저장하면 일지 목록에서 그 기록을 빛내고 알린다", async () => {
    await openApp();
    await writeRecord();
    await toast("가상하늘 학생 상담을 저장했어요");
    expect(currentMenu()).toContain("일지 목록");
    await waitFor(() => expect(document.querySelector(".lr.new")).not.toBeNull());
  });

  it("쓰다가 메뉴로 나가면 임시 저장했다고 알린다", async () => {
    const calls = await openApp();
    await pickStudent();
    await screen.findByText("신체 증상");
    openMenu("통계");
    await toast("쓰던 상담을 임시 저장했어요");
    expect(calls).toContain("draft_save");
    expect(currentMenu()).toContain("통계");
  });

  it("임시 저장이 안 되면 묻고, 나가기를 눌러야 나간다", async () => {
    await openApp({ draft_save: failing });
    await pickStudent();
    await screen.findByText("신체 증상");
    openMenu("통계");
    await screen.findByText("임시 저장하지 못했어요");
    await press("계속 쓰기");
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(currentMenu()).toContain("새 상담");
    openMenu("통계");
    await press("나가기");
    await waitFor(() => expect(currentMenu()).toContain("통계"));
  });

  it("단계 화면에서 펼친 사이드바는 그 화면에서만, 직접 접은 것은 계속 간다", async () => {
    await openApp();
    await pickStudent();
    await waitFor(() => expect(isFolded()).toBe(true));
    await press("사이드바 펼치기");
    expect(isFolded()).toBe(false);
    expect(localStorage.getItem("bodeum.sideFold")).toBeNull();
    openMenu("통계");
    await waitFor(() => expect(currentMenu()).toContain("통계"));
    await press("사이드바 접기");
    expect(isFolded()).toBe(true);
    expect(localStorage.getItem("bodeum.sideFold")).toBe("1");
  });
});

describe("일지 목록", () => {
  async function openLogs(handlers: Handlers = {}) {
    const calls = await openApp(handlers);
    openMenu("일지 목록");
    await waitFor(() => expect(document.querySelector(".lr")).not.toBeNull());
    return calls;
  }
  const openRecord = async () => {
    clickOn(".lr");
    await screen.findByText(/이 상담 기록/);
  };

  it("기록을 고치면 그 기록을 연 채로 돌아온다", async () => {
    await openLogs();
    await openRecord();
    await press(/수정/);
    await heading("고칠 곳을 눌러 주세요");
    expect(isFolded()).toBe(true);
    await press("주호소 고치기");
    await type("주호소", "복통");
    await press(/적용/);
    await press(/저장/);
    await toast("기록을 고쳤어요");
    await waitFor(() => expect(document.querySelector(".hl")).not.toBeNull());
    expect(currentMenu()).toContain("일지 목록");
  });

  it("상담 이력에서는 Ctrl+N이 그 학생의 새 상담을 연다", async () => {
    await openLogs();
    await openRecord();
    await press("상담 이력 보기");
    await button(/이 학생 새 상담/);
    expect(currentMenu()).toContain("일지 목록");
    key("n", { ctrlKey: true });
    await heading("어떤 상담이었나요?");
    expect(screen.getAllByText("가상하늘").length).toBeGreaterThan(0);
  });

  it("상담 이력에서 고치면 이력으로 돌아오고, 일지 목록으로 나갈 수 있다", async () => {
    await openLogs();
    await openRecord();
    await press("상담 이력 보기");
    await button(/이 학생 새 상담/);
    await waitFor(() => expect(document.querySelector("[data-id], .hr, .lr")).not.toBeNull());
    fireEvent.click((await screen.findAllByText("두통"))[0]);
    await press(/수정/);
    await heading("고칠 곳을 눌러 주세요");
    fireEvent.keyDown(window, { key: "Escape" });
    await button(/이 학생 새 상담/);
    clickOn(".bback");
    await waitFor(() => expect(screen.queryByRole("button", { name: /이 학생 새 상담/ })).toBeNull());
    expect(currentMenu()).toContain("일지 목록");
  });

  it("지운 기록은 Ctrl+Z로 되돌린다", async () => {
    const calls = await openLogs();
    await openRecord();
    await press(/삭제/);
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "삭제" }));
    await waitFor(() => expect(document.querySelector(".tact")).not.toBeNull());
    fireEvent.keyDown(document.body, { key: "z", ctrlKey: true });
    await waitFor(() => expect(calls).toContain("record_restore"));
  });

  it("내보내기에서 인쇄 미리보기를 열고 닫으면 일지 목록으로 돌아온다", async () => {
    await openLogs();
    await press(/내보내기/);
    fireEvent.click(await screen.findByRole("radio", { name: /인쇄/ }));
    await press(/미리보기/);
    await screen.findByText("인쇄 미리보기");
    expect(screen.queryByRole("navigation")).toBeNull();
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => expect(currentMenu()).toContain("일지 목록"));
  });

  it("백업 알림에서 바로 백업한다", async () => {
    await openLogs({ backup_status: () => ({ ...NO_BACKUP_DUE, due: true }) });
    await screen.findByText("아직 백업하지 않았어요.");
    clickOn(".bkban .b1");
    const dialog = await screen.findByRole("dialog");
    await within(dialog).findByText("USB");
    fireEvent.click(within(dialog).getByRole("button", { name: /백업하기/ }));
    await toast("USB에 백업했어요");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("알림 줄의 나중에를 누르면 백업·유통기한 알림이 함께 사라지지 않고 하나씩 사라진다", async () => {
    const calls = await openLogs({
      backup_status: () => ({ ...NO_BACKUP_DUE, due: true }),
      medicine_list: () => [medicine(1, "가상정", 5)],
    });
    const later = () => screen.queryAllByRole("button", { name: "나중에" });
    await waitFor(() => expect(later()).toHaveLength(2));
    fireEvent.click(later()[0]);
    await waitFor(() => expect(later()).toHaveLength(1));
    expect(calls).toContain("backup_snooze");
    fireEvent.click(later()[0]);
    await waitFor(() => expect(later()).toHaveLength(0));
    expect(calls).toContain("med_expiry_snooze");
  });

  it("유통기한 알림에서 가면 임박한 약품만 보이고, 약품 현황 메뉴를 다시 눌러도 그대로다", async () => {
    await openLogs({ medicine_list: () => [medicine(1, "가상정", -2), medicine(2, "가상연고", 300)], med_settings_get: () => MED_SETTINGS });
    await press("약품 현황 보기");
    await screen.findByText("가상정");
    expect(screen.queryByText("가상연고")).toBeNull();
    openMenu("약품 현황");
    await screen.findByText("가상정");
    expect(screen.queryByText("가상연고")).toBeNull();
    openMenu("통계");
    await waitFor(() => expect(currentMenu()).toContain("통계"));
    openMenu("약품 현황");
    await screen.findByText("가상연고");
  });
});
