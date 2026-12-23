// 화면 사이를 오가는 앱 전체 동작. 각 화면 안의 일이 아니라, 끝낸 뒤 어디로 가고 무엇을 알리는지를 본다.
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { clickOn, currentMenu, heading, openApp, openMenu, pickSheet, pickStudent, press, toast } from "./test/app";
import { STATUS, medicine } from "./test/backend";

describe("가져오기와 추가", () => {
  it("약품을 엑셀로 가져오면 약품 현황으로 돌아와 몇 가지인지 알린다", async () => {
    await openApp({ medicine_list: () => [medicine(1, "가상정", 300)] });
    openMenu("약품 현황");
    await press(/약품 추가/);
    fireEvent.click(await screen.findByRole("menuitem", { name: /엑셀로 가져오기/ }));
    await pickSheet();
    await press(/3가지 가져오기/);
    await toast("약품 3가지를 가져왔어요");
    expect(currentMenu()).toContain("약품 현황");
  });

  it("약품 한 가지 추가는 입력 창을 연다", async () => {
    await openApp();
    openMenu("약품 현황");
    await press(/약품 추가/);
    fireEvent.click(await screen.findByRole("menuitem", { name: /한 가지 추가/ }));
    expect(screen.queryByRole("menu")).toBeNull();
    await screen.findByRole("dialog");
  });

  it("가져오는 중에 메뉴를 누르면 묻고, 나가면 가져오기를 취소한다", async () => {
    const calls = await openApp();
    openMenu("약품 현황");
    await press(/약품 추가/);
    fireEvent.click(await screen.findByRole("menuitem", { name: /엑셀로 가져오기/ }));
    await pickSheet();
    openMenu("통계");
    await screen.findByText("약품 가져오기를 그만할까요?");
    await press("나가기");
    await waitFor(() => expect(currentMenu()).toContain("통계"));
    expect(calls).toContain("med_import_cancel");
  });

  it("후송 기록을 저장하면 목록으로 가고 결과를 나중에 적으라고 알린다", async () => {
    await openApp();
    openMenu("응급 후송");
    await waitFor(() => expect(document.querySelector(".content-top .bnew")).not.toBeNull());
    clickOn(".content-top .bnew");
    await heading(/누구를 병원으로/);
    await pickStudent();
    for (const title of [/어떤 증상/, /어떤 응급 처치/, /병원|이송|어떻게/, /결과를 적어/]) {
      await heading(title);
      await press(/^(다음|건너뛰기)/);
    }
    await press(/저장/);
    await toast("후송 기록을 저장했어요");
    await screen.findByText(/결과는 다녀온 뒤/);
    expect(currentMenu()).toContain("응급 후송");
  });

  it("기존 기록을 가져오면 일지 목록을 그 기간으로 연다", async () => {
    await openApp({ app_status: () => ({ ...STATUS, has_records: false }) });
    await press(/엑셀에서 가져오기/);
    expect(currentMenu()).toContain("새 상담");
    await pickSheet();
    await press(/4건 가져오기/);
    await toast("상담 기록 4건을 가져왔어요");
    expect(currentMenu()).toContain("일지 목록");
  });

  it("학생 명부를 가져오면 학생 명부로 돌아온다", async () => {
    await openApp();
    openMenu("학생 명부");
    await press(/학생 추가/);
    fireEvent.click(await screen.findByText(/엑셀/, { selector: "[role=menuitem] *, [role=menuitem]" }));
    await pickSheet();
    await press(/등록|가져오기/);
    await toast(/학년도 학생 3명을 등록했어요/);
    expect(currentMenu()).toContain("학생 명부");
  });
});

describe("설정", () => {
  it.each([
    ["휴지통", /휴지통/],
    ["결재란", /결재란/],
    ["자료 백업", "자료 백업"],
    ["도움말과 문의", /도움말/],
    ["상담 분류", /분류/],
  ])("%s 화면은 ← 설정으로 돌아온다", async (row, title) => {
    await openApp();
    openMenu("설정");
    await waitFor(() => expect(document.querySelector(".setrow")).not.toBeNull());
    fireEvent.click(screen.getByText(row, { selector: ".setrow .t" }));
    await heading(title);
    expect(currentMenu()).toContain("설정");
    clickOn(".bback");
    await heading("설정");
  });
});
