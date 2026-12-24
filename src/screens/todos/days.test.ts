import { describe, expect, it } from "vitest";
import type { Todo } from "../../api";
import { dayLine, dayMs, splitTodos, todoRange } from "./days";

const TODAY = "2027-03-10";
const todo = (due_on: string, done_at: number | null = null): Todo => ({ id: 1, due_on, title: due_on, memo: "", done_at, created_at: 0, updated_at: 0 });

it("보이는 달의 첫날과 끝 날, 오늘부터 이레 뒤까지 읽는다", () => {
  expect(todoRange(dayMs("2028-02-01"), "2027-12-28")).toEqual({
    from: "2028-02-01",
    to: "2028-02-29",
    today: "2027-12-28",
    soon: "2028-01-04",
    done_since: dayMs("2027-12-28"),
  });
});

describe("splitTodos", () => {
  it("지난 할 일은 안 한 것과 오늘 체크한 것만 남긴다", () => {
    const left = todo("2027-03-08");
    const checkedToday = todo("2027-03-05", dayMs(TODAY));
    const checkedBefore = todo("2027-03-04", dayMs(TODAY) - 1);
    expect(splitTodos([checkedBefore, checkedToday, left, todo(TODAY)], TODAY).past).toEqual([checkedToday, left]);
  });
  it("다가오는 할 일은 내일부터 이레 뒤까지다", () => {
    const days = [TODAY, "2027-03-11", "2027-03-17", "2027-03-18"].map((d) => todo(d));
    expect(splitTodos(days, TODAY).soon).toEqual([days[1], days[2]]);
  });
});

it.each<[Todo[], string]>([
  [[], "3월 10일 수요일"],
  [[todo(TODAY), todo(TODAY)], "3월 10일 수요일 · 할 일 2개"],
  [[todo(TODAY), todo(TODAY, 1)], "3월 10일 수요일 · 2개 중 1개 했어요"],
  [[todo(TODAY, 1)], "3월 10일 수요일 · 모두 했어요"],
])("%o의 한 줄은 %s", (todos, line) => {
  expect(dayLine(TODAY, todos)).toBe(line);
});

it("읽을 수 없는 날짜는 오늘로 본다", () => {
  expect(dayMs("언젠가")).toBe(new Date().setHours(0, 0, 0, 0));
});
