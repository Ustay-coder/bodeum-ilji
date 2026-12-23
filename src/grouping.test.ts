import { expect, it } from "vitest";
import { countBy, groupRuns } from "./grouping";

const firstLetter = (s: string) => s[0];

it("이어진 것끼리만 묶고 순서를 지킨다", () => {
  expect(groupRuns(["a1", "a2", "b1", "a3"], firstLetter)).toEqual([
    { key: "a", rows: ["a1", "a2"] },
    { key: "b", rows: ["b1"] },
    { key: "a", rows: ["a3"] },
  ]);
  expect(groupRuns([], firstLetter)).toEqual([]);
});

it("떨어져 있어도 같은 묶음이면 함께 센다", () => {
  expect([...countBy(["a1", "b1", "a2"], firstLetter)]).toEqual([["a", 2], ["b", 1]]);
});
