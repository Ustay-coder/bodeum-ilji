// 일지 목록·약품 현황의 움직임이 언제, 어느 줄에 얹히는지. 움직임 줄이기를 끈 PC처럼 두고 animate 호출을 센다
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Medicine } from "../api";
import { openApp, openMenu, press, type } from "../test/app";
import { medicine, RECORD } from "../test/backend";

/** 지금까지 움직인 것: "표시 이름 | 첫 프레임이 바꾸는 것 | 길이" */
let moved: string[] = [];

/** 무엇이 움직였나. 줄이면 번호, 줄 안이면 줄 번호와 칸 */
function nameOf(el: Element) {
  const row = el.closest<HTMLElement>("[data-id]");
  if (el === row) return `${el.classList.contains("seledge") ? "선" : "줄"} ${row.dataset.id}`;
  const what = el.matches(".gauge i") ? "막대" : (el.className || el.tagName).toString().split(" ").slice(0, 2).join(".");
  return row ? `${row.dataset.id} ${what}` : what;
}

beforeEach(() => {
  moved = [];
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  // jsdom은 자리를 재지 않는다. 모든 줄이 화면 안에 있는 것으로 친다
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 10, 100, 40));
  Element.prototype.animate = vi.fn(function (this: Element, frames: Keyframe[], options: KeyframeAnimationOptions) {
    moved.push(`${nameOf(this)} | ${Object.keys(frames[0]).join(",")} | ${options.duration}+${options.delay ?? 0}`);
    const a = { cancel: vi.fn() };
    Object.defineProperty(a, "onfinish", { set: (done: () => void) => queueMicrotask(done) });
    return a as unknown as Animation;
  }) as unknown as typeof Element.prototype.animate;
});

/** 목록 안의 움직임만 (패널·알림·단계 전환은 다른 곳에서 본다) */
const inList = () => moved.filter((m) => /^(줄|선|\d+) /.test(m));
const restart = () => (moved = []);

describe("약품 현황", () => {
  const meds = (): Medicine[] => Array.from({ length: 12 }, (_, i) => ({ ...medicine(i + 1, `가상약${i + 1}`, i === 0 ? 5 : 300), purchased: 10 }));
  async function openMeds(update: Partial<Medicine> = {}) {
    let list = meds();
    await openApp({
      medicine_list: () => [...list],
      medicine_update: () => {
        const next = { ...list[1], ...update };
        list = list.map((m) => (m.id === next.id ? next : m));
        return next;
      },
      medicine_create: () => {
        const added = { ...medicine(99, "가상새약", 300), purchased: 10 };
        list = [...list, added];
        return added;
      },
    });
    openMenu("약품 현황");
    await screen.findByText("가상약1");
  }
  const edit = async () => {
    fireEvent.click(screen.getByRole("row", { name: "가상약2 고치기" }));
    restart();
    await press(/저장/);
  };

  it("처음 열면 재고 막대가 차고 유통기한 꼬리표가 나타난다", async () => {
    await openMeds();
    expect(inList()).toMatchSnapshot();
  });

  it("다음 쪽과 앞 쪽은 줄이 미끄러져 들어온다", async () => {
    await openMeds();
    restart();
    await press("다음 ›");
    expect(inList()).toMatchSnapshot("다음 쪽");
    restart();
    await press("‹ 이전");
    expect(inList()).toMatchSnapshot("앞 쪽");
  });

  it("검색하면 자리가 바뀐 줄이 떠오르고, 쉬면 찾은 말이 빛난다", async () => {
    await openMeds();
    restart();
    await type("약품 검색", "약1");
    expect(inList()).toMatchSnapshot("검색 직후");
    restart();
    await waitFor(() => expect(inList()).toHaveLength(4));
    expect(inList()).toMatchSnapshot("쉰 뒤");
  });

  it("고친 칸만 빛난다", async () => {
    await openMeds({ on_hand: 7, memo: "두통" });
    await edit();
    await waitFor(() => expect(inList()).not.toHaveLength(0));
    expect(inList()).toMatchSnapshot();
  });

  it("바뀐 것 없이 저장하면 줄이 빛나기만 한다", async () => {
    await openMeds();
    await edit();
    await waitFor(() => expect(inList()).not.toHaveLength(0));
    expect(inList()).toMatchSnapshot();
  });

  it("새 약품이 다른 쪽에 있으면 그 쪽을 열고 내려앉는다", async () => {
    await openMeds();
    await press(/약품 추가/);
    fireEvent.click(await screen.findByRole("menuitem", { name: /한 가지 추가/ }));
    await type("약품명", "가상새약");
    restart();
    await press(/저장/);
    await screen.findByText("가상새약");
    expect(inList()).toMatchSnapshot();
  });
});

describe("일지 목록", () => {
  async function openLogs() {
    let rows = [1, 2, 3].map((id) => ({ ...RECORD, id }));
    const removed = rows[1];
    await openApp({
      record_search: ({ filter }) => {
        const f = filter as { keyword: string | null };
        const items = f.keyword ? rows.slice(1) : rows;
        return { items: [...items], total: items.length, by_category: [], truncated: false };
      },
      record_get: ({ id }) => rows.find((r) => r.id === id),
      record_delete: () => ((rows = rows.filter((r) => r.id !== removed.id)), null),
      record_restore: () => ((rows = [rows[0], removed, rows[1]]), null),
    });
    openMenu("일지 목록");
    await waitFor(() => expect(document.querySelectorAll(".lr")).toHaveLength(3));
    restart();
  }
  const row = (id: number) => document.querySelector<HTMLElement>(`.lr[data-id="${id}"]`) ?? document.body;

  it("처음 열 때는 움직이지 않고, 검색하면 줄이 떠오르고 찾은 말이 빛난다", async () => {
    await openLogs();
    expect(inList()).toEqual([]);
    fireEvent.change(screen.getByLabelText(/검색$/), { target: { value: "두통" } });
    await waitFor(() => expect(inList()).not.toHaveLength(0));
    expect(inList()).toMatchSnapshot();
  });

  it("다른 줄을 열면 보라 선이 미끄러지고, 닫아도 흐리게 남는다", async () => {
    await openLogs();
    const edge = document.querySelector<HTMLElement>(".seledge");
    fireEvent.click(row(1));
    expect([edge?.dataset.id, edge?.style.opacity]).toEqual(["1", "1"]);
    fireEvent.click(row(3));
    expect(edge?.dataset.id).toBe("3");
    expect(inList()).toMatchSnapshot();
    fireEvent.click(document.querySelector<HTMLElement>(".shade") ?? document.body);
    expect(edge?.style.opacity).toBe("0.3");
  });

  it("지운 줄은 접히고, 되돌리면 그 줄만 펴진다", async () => {
    await openLogs();
    fireEvent.click(row(2));
    await press(/삭제/);
    restart();
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "삭제" }));
    await waitFor(() => expect(document.querySelectorAll(".lr")).toHaveLength(2));
    expect(inList()).toMatchSnapshot("지움");
    restart();
    await press(/되돌리기/);
    await waitFor(() => expect(document.querySelectorAll(".lr")).toHaveLength(3));
    expect(inList()).toMatchSnapshot("되돌림");
  });
});
