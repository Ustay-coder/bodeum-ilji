import { describe, expect, it } from "vitest";
import { dayClass, monthCells, monthStart, pickDay } from "./calendar";

const dec = (day: number) => new Date(2026, 11, day).getTime();

describe("달력", () => {
  it("해가 바뀌어도 앞뒤 달로 넘어간다", () => {
    expect(monthStart(dec(23))).toBe(dec(1));
    expect(monthStart(dec(23), 1)).toBe(new Date(2027, 0, 1).getTime());
  });

  it("1일의 요일만큼 비우고 그 달의 날을 모두 넣는다", () => {
    const cells = monthCells(dec(1)); // 2026년 12월 1일은 화요일
    expect(cells.slice(0, 3)).toEqual([null, null, dec(1)]);
    expect(cells).toHaveLength(2 + 31);
  });

  it("처음 누르면 시작, 다음에 누르면 끝", () => {
    const first = pickDay({ from: dec(1), to: dec(5) }, "from", dec(10));
    expect(first).toEqual({ range: { from: dec(10), to: dec(10) }, picking: "to" });
    expect(pickDay(first.range, first.picking, dec(12))).toEqual({ range: { from: dec(10), to: dec(12) }, picking: "from" });
  });

  it("끝을 고를 차례에 시작보다 앞을 누르면 거기서 다시 시작한다", () => {
    expect(pickDay({ from: dec(10), to: dec(20) }, "to", dec(3))).toEqual({ range: { from: dec(3), to: dec(20) }, picking: "to" });
  });

  it("기간의 처음·끝과 주말을 구분한다", () => {
    const range = { from: dec(5), to: dec(7) }; // 토~월
    expect([4, 5, 6, 7].map((d) => dayClass(dec(d), range))).toEqual(["cd", "cd in end s w6", "cd in w0", "cd in end e"]);
  });
});
