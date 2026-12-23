// 약품 현황: 보기 묶음, 찾기, 쪽 넘기기, 고치기·추가·지우기
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { Medicine } from "../api";
import { heading, openApp, openMenu, press, toast, type } from "../test/app";
import { failing, medicine, type Handlers } from "../test/backend";

const PILL: Medicine = { ...medicine(1, "가상정", 5), purchased: 10, on_hand: 4, memo: "두통" };
const EMPTY: Medicine = { ...medicine(2, "가상연고", 300), on_hand: 0 };
const PAST: Medicine = { ...medicine(3, "가상밴드", -3), purchased: 0 };
const PLAIN: Medicine = { ...medicine(4, "가상파스", 0), expires_on: null };

/** 약품 현황을 연다. 목록은 매번 새로 준다 (Rust에서 다시 읽는 것처럼) */
async function openMedicines(list: Medicine[] = [PILL, EMPTY, PAST, PLAIN], handlers: Handlers = {}) {
  const calls = await openApp({ medicine_list: () => [...list], ...handlers });
  openMenu("약품 현황");
  await heading("약품 현황");
  if (list.length) await waitFor(() => expect(names()).not.toHaveLength(0));
  return calls;
}
const names = () => [...document.querySelectorAll(".mrow[data-id] .nm")].map((n) => n.textContent);
const tab = (name: RegExp) => screen.getByRole("tab", { name });
const openRow = async (name: string) => {
  fireEvent.click(await screen.findByRole("row", { name: `${name} 고치기` }));
  return screen.findByRole("dialog", { name: "약품 고치기" });
};
const openAdd = async () => {
  await press(/약품 추가/);
  fireEvent.click(await screen.findByRole("menuitem", { name: /한 가지 추가/ }));
  return screen.findByRole("dialog", { name: "약품 추가" });
};
const listReads = (calls: string[]) => calls.filter((c) => c === "medicine_list").length;

describe("목록", () => {
  it("남은 날과 재고를 보여 준다", async () => {
    await openMedicines();
    const cells = (name: string) => screen.getByRole("row", { name: `${name} 고치기` });
    expect(cells("가상정").textContent).toContain("D-5");
    expect(cells("가상밴드").textContent).toContain("기한 지남");
    expect(cells("가상연고").querySelector(".dday")).toBeNull();
    expect(cells("가상파스").querySelector(".c-exp")?.textContent).toBe("-");
    expect(cells("가상정").querySelector<HTMLElement>(".gauge i")?.style.width).toBe("40%");
    expect(cells("가상밴드").querySelector(".gauge")).toBeNull();
  });

  it("다 쓴 약품과 유통기한이 가까운 약품만 볼 수 있다", async () => {
    await openMedicines();
    fireEvent.click(tab(/다 쓴 약품 1/));
    expect(names()).toEqual(["가상연고"]);
    fireEvent.click(tab(/유통기한 임박 2/));
    expect(names()).toEqual(["가상밴드", "가상정"]);
    fireEvent.click(tab(/전체 4/));
    expect(names()).toHaveLength(4);
  });

  it("이름과 비고로 찾고, 없으면 없다고 말한다", async () => {
    await openMedicines();
    await type("약품 검색", "두 통");
    expect(names()).toEqual(["가상정"]);
    await type("약품 검색", "연고");
    expect(document.querySelector("mark")?.textContent).toBe("연고");
    await type("약품 검색", "없는약");
    await screen.findByText("‘없는약’ 약품이 없어요");
    fireEvent.keyDown(screen.getByLabelText("약품 검색"), { key: "Escape" });
    expect(names()).toHaveLength(4);
  });

  it("열 가지씩 쪽을 넘긴다", async () => {
    await openMedicines(Array.from({ length: 85 }, (_, i) => medicine(i + 1, `가상약${i + 1}`, 300)));
    const pager = screen.getByRole("navigation", { name: "쪽" });
    expect(pager.textContent).toContain("85가지 중 1–10");
    expect(pager.textContent).toContain("12…9");
    fireEvent.click(within(pager).getByRole("button", { name: "9" }));
    expect(names()).toEqual([81, 82, 83, 84, 85].map((n) => `가상약${n}`));
    expect(within(pager).getByRole("button", { name: "다음 ›" }).hasAttribute("disabled")).toBe(true);
    fireEvent.click(within(pager).getByRole("button", { name: "‹ 이전" }));
    expect(pager.textContent).toContain("71–80");
    fireEvent.click(within(pager).getByRole("button", { name: "다음 ›" }));
    expect(pager.textContent).toContain("81–85");
  });

  it("약품이 없으면 넣는 방법을 알린다", async () => {
    await openMedicines([]);
    await screen.findByText("아직 약품이 없어요");
  });

  it("읽지 못하면 알린다", async () => {
    await openApp({ medicine_list: failing });
    openMenu("약품 현황");
    expect((await screen.findByRole("alert")).textContent).toContain("약품 현황을 불러오지 못했어요");
  });

  it("엑셀로 저장한 결과를 알린다", async () => {
    let path: string | null = null;
    let save: () => unknown = () => 4;
    const calls = await openMedicines(undefined, { "plugin:dialog|save": () => path, medicine_export: () => save() });
    await press("엑셀로 내보내기");
    expect(calls).not.toContain("medicine_export");
    path = "C:/약품.xlsx";
    await press("엑셀로 내보내기");
    await toast("약품 4가지를 엑셀로 저장했어요");
    save = () => failing({});
    await press("엑셀로 내보내기");
    await toast("저장하지 못했어요");
  });

  it("브라우저를 열지 못하면 알리고, 줄은 열지 않는다", async () => {
    await openMedicines([PILL], { drug_info_open: failing });
    await press(/가상정 약품 정보 찾기/);
    await toast("브라우저를 열지 못했어요");
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("고치기와 추가", () => {
  it("수량을 고치면 바뀔 값을 보여 주고 저장한 뒤 다시 읽는다", async () => {
    const update = vi.fn(() => ({ ...PILL, on_hand: 5 }));
    const calls = await openMedicines(undefined, { medicine_update: update });
    const before = listReads(calls);
    fireEvent.keyDown(await screen.findByRole("row", { name: "가상정 고치기" }), { key: "Enter" });
    const panel = await screen.findByRole("dialog", { name: "약품 고치기" });
    await press("보유 수량 하나 더하기");
    expect(panel.textContent).toContain("4 → 5");
    await press("구입 수량 하나 빼기");
    fireEvent.keyDown(screen.getByLabelText("보유 수량"), { key: "Enter", ctrlKey: true });
    await toast("가상정을(를) 고쳤어요");
    expect(update).toHaveBeenCalledWith({
      id: 1,
      input: { name: "가상정", unit: "개", purchased: 9, on_hand: 5, memo: "두통", expires_on: PILL.expires_on },
    });
    await waitFor(() => expect(listReads(calls)).toBeGreaterThan(before));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("이름만 넣어도 추가된다", async () => {
    const create = vi.fn(() => medicine(9, "가상시럽", 0));
    await openMedicines(undefined, { medicine_create: create });
    const panel = await openAdd();
    await press(/저장/);
    await screen.findByText("약품명을 넣어 주세요.");
    fireEvent.change(within(panel).getByLabelText("약품명"), { target: { value: "가상시럽" } });
    await within(panel).findByRole("button", { name: /약품 정보 찾기/ });
    await type("구입 수량", "3개");
    await press(/저장/);
    await toast("가상시럽을(를) 넣었어요");
    expect(create).toHaveBeenCalledWith({ input: { name: "가상시럽", unit: "", purchased: 3, on_hand: 0, memo: "", expires_on: null } });
  });

  it("유통기한을 바꾸면 남은 날이 바로 보인다", async () => {
    await openMedicines();
    const panel = await openRow("가상정");
    const hint = () => panel.querySelector(".dday")?.textContent;
    for (const [days, text] of [[-1, "기한 지남"], [0, "오늘까지"], [12, "D-12"], [400, "400일 남음"]] as const) {
      await type("유통기한", medicine(0, "", days).expires_on ?? "");
      expect(hint()).toBe(text);
    }
    await type("유통기한", "");
    expect(hint()).toBeUndefined();
  });

  it.each([
    [{ code: "DUPLICATE_NAME" }, "이름과 단위가 같은 약품이 이미 있어요."],
    [{ code: "VALIDATION", field: "expires_on" }, "유통기한 날짜를 다시 확인해 주세요."],
    [{ code: "STORAGE" }, "저장하지 못했어요. 다시 해 주세요."],
  ])("저장이 %j로 안 되면 까닭을 말한다", async (error, message) => {
    await openMedicines(undefined, {
      medicine_update: () => {
        throw error;
      },
    });
    await openRow("가상정");
    await press(/저장/);
    await screen.findByText(message);
  });

  it("묻고 나서 지운다. 지우지 못하면 알린다", async () => {
    let remove = failing;
    const calls = await openMedicines(undefined, { medicine_delete: (args) => remove(args) });
    await openRow("가상정");
    const confirm = async () => {
      await press("약품 지우기");
      fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "지우기" }));
    };
    await confirm();
    await screen.findByText("지우지 못했어요. 다시 해 주세요.");
    remove = () => null;
    const before = listReads(calls);
    await confirm();
    await toast("가상정을(를) 지웠어요");
    await waitFor(() => expect(listReads(calls)).toBeGreaterThan(before));
  });
});
