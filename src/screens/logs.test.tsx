// 일지 목록: 기간·검색·필터가 어떤 조건으로 찾고, 결과를 어떻게 보여 주는지
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { Filter, RecordRow } from "../api";
import { button, currentMenu, openApp, openMenu, press, toast } from "../test/app";
import { failing, RECORD, startBackend, STATUS, type Handlers } from "../test/backend";
import { addDays, monthRange, parseYmd, startOfDay, termRange, todayRange, weekRange, ymd } from "../time";

const found = (items: RecordRow[], more = {}) => ({ items, total: items.length, by_category: [], truncated: false, ...more });

/** 일지 목록을 연다. lastFilter는 마지막으로 찾은 조건 */
async function openLogs(result: () => unknown = () => found([RECORD]), handlers: Handlers = {}) {
  const search = vi.fn((args: Record<string, unknown>) => (args.filter, result()));
  const calls = await openApp({ record_search: search, ...handlers });
  openMenu("일지 목록");
  await waitFor(() => expect(search).toHaveBeenCalled());
  const lastFilter = () => search.mock.lastCall?.[0].filter as Filter;
  return { calls, search, lastFilter };
}
const tab = (name: string | RegExp) => screen.getByRole("tab", { name });
const rowsShown = () => document.querySelectorAll(".lr").length;
const summary = () => document.querySelector(".sumline")?.textContent;
const pickDay = (dialog: HTMLElement, day: number) => fireEvent.click(within(dialog).getByRole("button", { name: String(day) }));

describe("기간", () => {
  it("오늘에서 이번 주, 이번 달로 바꾸면 그 기간으로 찾는다", async () => {
    const { lastFilter } = await openLogs();
    expect(lastFilter()).toMatchObject(todayRange());
    fireEvent.click(tab("이번 주"));
    await waitFor(() => expect(lastFilter()).toMatchObject(weekRange()));
    fireEvent.click(tab("이번 달"));
    await waitFor(() => expect(lastFilter()).toMatchObject(monthRange()));
    await waitFor(() => expect(summary()).toContain("이번 달 1건"));
  });

  it("지난 달을 골라 적용하면 탭에 기간이 적힌다", async () => {
    const { lastFilter } = await openLogs();
    fireEvent.click(tab("기간 선택"));
    await press("지난 달");
    await press(/적용/);
    const last = monthRange(Date.now(), -1);
    await waitFor(() => expect(lastFilter()).toMatchObject(last));
    expect(screen.queryByRole("dialog", { name: "기간 선택" })).toBeNull();
    const d = new Date(last.from);
    expect(tab(new RegExp(`${d.getMonth() + 1}\\. 1\\. ~`)).getAttribute("aria-selected")).toBe("true");
  });

  it("달력은 처음 누르면 시작, 다음에 누르면 끝이고 Enter로 적용한다", async () => {
    const { lastFilter } = await openLogs();
    fireEvent.click(tab("기간 선택"));
    const dialog = await screen.findByRole("dialog", { name: "기간 선택" });
    fireEvent.click(within(dialog).getByRole("button", { name: "1학기" }));
    const from = new Date(termRange(1).from);
    expect(dialog.textContent).toContain(`${from.getFullYear()}년 3월`);
    fireEvent.click(within(dialog).getByRole("button", { name: "다음 달" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "다음 달" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "이전 달" }));
    pickDay(dialog, 10);
    pickDay(dialog, 12);
    expect(dialog.textContent).toContain("3일 동안");
    fireEvent.keyDown(within(dialog).getByLabelText("시작"), { key: "Enter" });
    const at = (day: number) => new Date(from.getFullYear(), 3, day).getTime();
    await waitFor(() => expect(lastFilter()).toMatchObject({ from: at(10), to: at(13) }));
  });

  it("끝이 시작보다 빠르면 적용할 수 없다", async () => {
    await openLogs();
    fireEvent.click(tab("기간 선택"));
    const dialog = await screen.findByRole("dialog", { name: "기간 선택" });
    fireEvent.change(within(dialog).getByLabelText("시작"), { target: { value: "2026-12-20" } });
    fireEvent.change(within(dialog).getByLabelText("끝"), { target: { value: "2026-12-01" } });
    expect(dialog.textContent).toContain("끝 날짜가 시작보다 빨라요");
    expect(within(dialog).getByRole("button", { name: /적용/ }).hasAttribute("disabled")).toBe(true);
  });
});

describe("검색과 필터", () => {
  it("고른 필터로 찾고, 맞는 기록이 없으면 필터를 끌 수 있다", async () => {
    let empty = false;
    const { lastFilter } = await openLogs(() => found(empty ? [] : [RECORD]));
    empty = true;
    await press(/^필터/);
    const dialog = await screen.findByRole("dialog", { name: "필터" });
    for (const chip of ["2학년", "4학년", "3반", "신체 증상", "보건실 안정"]) fireEvent.click(within(dialog).getByRole("button", { name: chip }));
    fireEvent.click(within(dialog).getByRole("button", { name: "4학년" }));
    fireEvent.click(within(dialog).getByRole("button", { name: /결과/ }));
    await waitFor(() => expect(lastFilter()).toMatchObject({ grades: [2], classes: [3], category_ids: [1], action_ids: [1], keyword: null }));
    await screen.findByText("오늘 · 2학년 · 3반 · 신체 증상 · 보건실 안정 조건으로 찾았어요");
    expect(summary()).toContain("필터 4개");
    await press("필터 끄기");
    await waitFor(() => expect(lastFilter()).toMatchObject({ grades: [], classes: [], category_ids: [], action_ids: [] }));
    await screen.findByText("오늘은 아직 기록이 없어요");
  });

  it("전체와 초기화는 고른 것을 지운다", async () => {
    const { lastFilter } = await openLogs();
    await press(/^필터/);
    const dialog = await screen.findByRole("dialog", { name: "필터" });
    const click = (name: string, i = 0) => fireEvent.click(within(dialog).getAllByRole("button", { name })[i]);
    click("2학년");
    click("3반");
    click("전체");
    await waitFor(() => expect(lastFilter()).toMatchObject({ grades: [], classes: [3] }));
    click("전체", 1);
    await waitFor(() => expect(lastFilter()).toMatchObject({ classes: [] }));
    click("신체 증상");
    click("초기화");
    await waitFor(() => expect(lastFilter()).toMatchObject({ category_ids: [] }));
  });

  it("검색어는 찾은 말에 표시하고, Esc로 지운다", async () => {
    const { lastFilter } = await openLogs();
    const input = screen.getByLabelText(/검색$/);
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "두통" } });
    await waitFor(() => expect(lastFilter().keyword).toBe("두통"));
    await waitFor(() => expect(document.querySelector("mark")?.textContent).toBe("두통"));
    expect(summary()).toContain("오늘 · ‘두통’ 검색");
    fireEvent.keyDown(input, { key: "Escape" });
    await waitFor(() => expect(lastFilter().keyword).toBeNull());
  });

  it("검색만 했는데 없으면 검색 지우기를 권한다", async () => {
    const { lastFilter } = await openLogs(() => found([]));
    fireEvent.change(screen.getByLabelText(/검색$/), { target: { value: "없는말" } });
    await screen.findByText("오늘 · ‘없는말’ 조건으로 찾았어요");
    fireEvent.click(await screen.findByText("검색 지우기"));
    await waitFor(() => expect(lastFilter().keyword).toBeNull());
  });
});

describe("결과", () => {
  it("날짜마다 묶고 건수와 분류를 요약한다", async () => {
    const yesterday = addDays(Date.now(), -1);
    const rows = [
      { ...RECORD, id: 1, categories: ["신체 증상", "기타"], action_memo: "귀가" },
      { ...RECORD, id: 2 },
      { ...RECORD, id: 3, occurred_at: yesterday, chief_complaint: null },
    ];
    await openLogs(() => found(rows, { by_category: [{ id: 1, name: "신체 증상", count: 3 }, { id: 2, name: "기타", count: 1 }], truncated: true }));
    await waitFor(() => expect(rowsShown()).toBe(3));
    const heads = [...document.querySelectorAll(".dayh")].map((h) => h.textContent);
    expect(heads).toHaveLength(2);
    expect(heads[0]).toMatch(/오늘2건$/);
    expect(heads[1]).toMatch(/요일1건$/);
    expect(summary()).toContain("신체 증상 3 · 기타 1");
    expect(document.querySelector(".lr")?.textContent).toMatch(/2-3\/1가상하늘신체 증상 외 1두통보건실 안정 \(귀가\)/);
    screen.getByText(/최근 3건까지만 보여요/);
  });

  it("지운 기록을 되돌리면 목록을 다시 읽는다", async () => {
    const { calls, search } = await openLogs();
    await waitFor(() => expect(rowsShown()).toBe(1));
    fireEvent.click(document.querySelector<HTMLElement>(".lr") ?? document.body);
    await press(/삭제/);
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "삭제" }));
    await toast("가상하늘 학생 기록을 휴지통으로 옮겼어요");
    await waitFor(() => expect(search).toHaveBeenCalledTimes(2));
    await press(/되돌리기/);
    await waitFor(() => expect(search).toHaveBeenCalledTimes(3));
    expect(calls).toContain("record_restore");
  });

  it("불러오지 못하면 알린다", async () => {
    await openLogs(() => failing({}));
    expect((await screen.findByRole("alert")).textContent).toContain("기록을 불러오지 못했어요");
  });

  it("기록이 하나도 없으면 첫 상담이나 가져오기를 권한다", async () => {
    await openLogs(() => found([]), { app_status: () => ({ ...STATUS, has_records: false }) });
    await screen.findByText("아직 상담 기록이 없어요");
    await button("첫 상담 기록하기");
    await press("엑셀로 쓰던 기록 가져오기");
    await screen.findByText("기존 상담 기록을 가져와요");
    expect(currentMenu()).toContain("일지 목록");
  });

  it("오늘이 아닌 기간이 비면 그 기간을 말한다", async () => {
    await openLogs(() => found([]));
    fireEvent.click(tab("이번 주"));
    const title = await screen.findByText("이 기간에는 기록이 없어요");
    expect(title.parentElement?.textContent).toContain("이번 주");
  });

  it("내보내기에는 지금 기간과 조건이 적힌다", async () => {
    await openLogs();
    await press(/^필터/);
    fireEvent.click(await screen.findByRole("button", { name: "2학년" }));
    fireEvent.click(tab("이번 주"));
    await waitFor(() => expect(summary()).toContain("이번 주 · 필터 1개 1건"));
    await press(/내보내기/);
    const dialog = await screen.findByRole("dialog", { name: "내보내기" });
    expect(dialog.textContent).toMatch(/이번 주 \(.+ ~ .+\)·2학년1건/);
  });
});

it("날짜 칸의 값은 PC 시간대의 0시로 읽는다", () => {
  startBackend();
  const today = startOfDay(Date.now());
  expect(parseYmd(ymd(today))).toBe(today);
  expect(parseYmd("2026-1-1")).toBeNull();
});
