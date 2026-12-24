// 할 일: 적기, 체크, 다른 날 보기, 고치기·지우기·되돌리기, 메뉴 숫자와 처음 화면, 자정
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Todo, TodoInput } from "../api";
import { TODAY_CHECK_MS } from "../app/useToday";
import { currentMenu, heading, key, menu, openApp, openMenu, press, toast, type } from "../test/app";
import { failing, type Handlers } from "../test/backend";

const NOON = new Date(2027, 2, 10, 12).getTime();
const make = (id: number, due_on: string, title: string, rest: Partial<Todo> = {}): Todo => ({
  id,
  due_on,
  title,
  memo: "",
  done_at: null,
  created_at: id,
  updated_at: id,
  ...rest,
});

/** 내부 명령처럼 고칠 때마다 저장하고 다시 읽게 하는 할 일 저장소 */
function store(start: Todo[]): Handlers {
  let rows = start;
  let next = 100;
  const put = (t: Todo) => {
    rows = [...rows.filter((r) => r.id !== t.id), t].sort((a, b) => a.created_at - b.created_at);
    return t;
  };
  const patch = (id: unknown, part: Partial<Todo>) => {
    rows = rows.map((r) => (r.id === id ? { ...r, ...part } : r));
  };
  return {
    todo_list: () => rows,
    todo_create: ({ input }) => put({ ...make(next, "", ""), ...(input as TodoInput), id: next++ }),
    todo_update: ({ id, input }) => patch(id, input as TodoInput),
    todo_set_done: ({ id, done }) => patch(id, { done_at: done ? Date.now() : null }),
    todo_delete: ({ id }) => {
      rows = rows.filter((r) => r.id !== id);
    },
    todo_restore: ({ todo }) => put({ ...(todo as Todo), id: next++ }),
  };
}

const START = [
  make(1, "2027-03-08", "건전지 주문"),
  make(2, "2027-03-10", "구급함 점검"),
  make(3, "2027-03-10", "보건 수업", { memo: "3교시" }),
  make(4, "2027-03-12", "점검표 제출"),
];

async function openTodos(rows = START, handlers: Handlers = {}) {
  const calls = await openApp({ ...store(rows), ...handlers });
  openMenu("할 일");
  await heading("오늘 할 일");
  return calls;
}
const badge = () => within(menu()).queryByLabelText(/^오늘 할 일 \d+개$/)?.textContent ?? null;
const box = (name: string) => screen.findByRole("checkbox", { name });
const write = async (title: string) => {
  await type("할 일 쓰기", title);
  key("Enter");
};
const openRow = async (title: string) => {
  await press(`${title} 고치기`);
  return screen.findByRole("dialog", { name: "할 일 고치기" });
};

beforeEach(() => {
  vi.useFakeTimers({ now: NOON, shouldAdvanceTime: true });
});

describe("오늘 할 일", () => {
  it("오늘 것, 지난 것, 다가오는 것을 나눠 보여 준다", async () => {
    await openTodos();
    await screen.findByText("3월 10일 수요일 · 할 일 2개");
    const past = screen.getByRole("region", { name: "지난 할 일" });
    expect(past.textContent).toContain("아직 안 한 일 1개");
    expect(past.textContent).toContain("3월 8일 (월)");
    expect(screen.getByRole("region", { name: "다가오는 할 일" }).textContent).toContain("점검표 제출");
    expect(screen.getByText("3교시")).toBeTruthy();
    expect(badge()).toBe("2");
  });

  it("Enter로 이어서 적는다. 한글을 조합하는 중의 Enter와 빈 칸은 넘긴다", async () => {
    await openTodos([]);
    await type("할 일 쓰기", "공문 보고");
    const input = screen.getByLabelText<HTMLInputElement>("할 일 쓰기");
    expect(document.activeElement).toBe(input);
    fireEvent.keyDown(input, { key: "Enter", isComposing: true });
    expect(input.value).toBe("공문 보고");
    key("Enter");
    await box("공문 보고");
    expect(input.value).toBe("");
    key("Enter");
    await write("소식지 결재");
    await box("소식지 결재");
    expect(screen.getAllByRole("checkbox")).toHaveLength(2);
    expect(badge()).toBe("2");
  });

  it("체크하면 자리에 그대로 남고 숫자가 준다. 다시 누르면 돌아온다", async () => {
    await openTodos();
    fireEvent.click(await box("구급함 점검"));
    await screen.findByText(/2개 중 1개 했어요/);
    expect((await box("구급함 점검")).getAttribute("aria-checked")).toBe("true");
    expect(screen.getAllByRole("checkbox")[0]).toBe(await box("구급함 점검"));
    expect(badge()).toBe("1");
    fireEvent.click(await box("보건 수업"));
    await screen.findByText(/모두 했어요/);
    expect(badge()).toBeNull();
    fireEvent.click(await box("보건 수업"));
    await waitFor(() => expect(badge()).toBe("1"));
  });

  it("저장하지 못하면 알리고 쓴 말을 돌려놓는다", async () => {
    await openTodos([], { todo_create: failing });
    await write("공문 보고");
    await toast("저장하지 못했어요");
    await waitFor(() => expect(screen.getByLabelText<HTMLInputElement>("할 일 쓰기").value).toBe("공문 보고"));
  });

  it("읽지 못하면 알린다", async () => {
    await openApp({ todo_list: failing });
    openMenu("할 일");
    expect((await screen.findByRole("alert")).textContent).toContain("할 일을 불러오지 못했어요");
  });
});

describe("달력", () => {
  it("다른 날을 누르면 그날 할 일을 보고 그날에 적는다", async () => {
    await openTodos();
    await press("3월 12일, 할 일 1개");
    await heading("3월 12일 할 일");
    expect(screen.queryByRole("region", { name: "지난 할 일" })).toBeNull();
    await write("소독 업체 방문");
    await press("3월 12일, 할 일 2개");
    expect(badge()).toBe("2");
    await press("오늘 보기");
    await heading("오늘 할 일");
    expect(screen.getByRole("region", { name: "다가오는 할 일" }).textContent).toContain("7일 안 2개");
  });

  it("달을 넘기면 그 달을 읽는다", async () => {
    const list = vi.fn(() => START);
    await openTodos(START, { todo_list: list });
    await press("다음 달");
    await screen.findByText("2027년 4월");
    await waitFor(() => expect(list).toHaveBeenLastCalledWith({ range: expect.objectContaining({ from: "2027-04-01", to: "2027-04-30", today: "2027-03-10" }) }));
  });
});

describe("고치기", () => {
  it("내용·날짜·메모를 고친다", async () => {
    await openTodos();
    const panel = await openRow("구급함 점검");
    await type("할 일", " ");
    fireEvent.keyDown(within(panel).getByLabelText("할 일"), { key: "Enter", ctrlKey: true });
    await within(panel).findByText("할 일을 적어 주세요.");
    await type("할 일", "구급함 채우기");
    await type("날짜", "");
    await press(/^저장/);
    await within(panel).findByText("날짜를 골라 주세요.");
    await type("날짜", "2027-03-11");
    fireEvent.change(within(panel).getByRole("textbox", { name: /메모/ }), { target: { value: "밴드" } });
    await press(/^저장/);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const soon = await screen.findByRole("region", { name: "다가오는 할 일" });
    await waitFor(() => expect(soon.textContent).toContain("구급함 채우기밴드3월 11일 (목)"));
    expect(badge()).toBe("1");
  });

  it("저장하지 못하면 패널을 닫지 않는다", async () => {
    await openTodos(START, { todo_update: failing });
    await openRow("구급함 점검");
    await press(/^저장/);
    await toast("저장하지 못했어요");
    expect(screen.queryByRole("dialog")).not.toBeNull();
  });

  it("지우고 Ctrl+Z로 메모와 체크까지 되돌린다", async () => {
    await openTodos([make(3, "2027-03-10", "보건 수업", { memo: "3교시", done_at: NOON })]);
    const panel = await openRow("보건 수업");
    expect(panel.textContent).toContain("오늘 오후 12:00에 했어요");
    await press("할 일 지우기");
    await toast("할 일을 지웠어요");
    await waitFor(() => expect(screen.queryByRole("checkbox")).toBeNull());
    fireEvent.keyDown(document.body, { key: "z", ctrlKey: true });
    expect((await box("보건 수업")).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByText("3교시")).toBeTruthy();
  });
});

describe("처음 화면과 자정", () => {
  it("처음 화면에는 개수만 보이고, 누르면 할 일로 간다", async () => {
    await openApp(store(START));
    const link = await screen.findByRole("button", { name: "오늘 할 일 2개" });
    expect(screen.queryByText("구급함 점검")).toBeNull();
    fireEvent.click(link);
    await heading("오늘 할 일");
    expect(currentMenu()).toContain("할 일");
  });

  it("할 일이 없으면 처음 화면에 아무것도 보이지 않는다", async () => {
    const calls = await openApp();
    await waitFor(() => expect(calls).toContain("todo_list"));
    expect(screen.queryByRole("button", { name: /오늘 할 일/ })).toBeNull();
  });

  it("켜 둔 채 자정이 지나면 새 날짜의 할 일로 바뀐다", async () => {
    await openTodos([...START, make(5, "2027-03-11", "내일 일")]);
    await press(/^3월 12일/);
    vi.setSystemTime(new Date(2027, 2, 11, 0, 0, 5));
    act(() => vi.advanceTimersByTime(TODAY_CHECK_MS));
    await screen.findByText("3월 11일 목요일 · 할 일 1개");
    expect(screen.getByRole("region", { name: "지난 할 일" }).textContent).toContain("아직 안 한 일 3개");
    expect(badge()).toBe("1");
  });
});
