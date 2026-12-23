import { describe, expect, it } from "vitest";
import { medicine } from "../../test/backend";
import { countViews, GAP, pageCount, pageNums, pickMedicines } from "./list";

const LIST = [{ ...medicine(1, "가상정", 9), memo: "두통" }, { ...medicine(2, "가상 연고", 3), on_hand: 0 }, medicine(3, "가상밴드", 90)];
const ids = (view: "all" | "out" | "soon", query = "") => pickMedicines(LIST, { view, query, expiryDays: 30 }).map((m) => m.id);

describe("약품 고르기", () => {
  it("빈칸을 무시하고 이름과 비고에서 찾는다", () => {
    expect(ids("all")).toEqual([1, 2, 3]);
    expect(ids("all", "상연고")).toEqual([2]);
    expect(ids("all", "두 통")).toEqual([1]);
  });

  it("유통기한 임박은 날짜가 가까운 것부터", () => {
    expect(ids("soon")).toEqual([2, 1]);
    expect(ids("out")).toEqual([2]);
    expect(countViews(LIST, 30)).toEqual({ all: 3, out: 1, soon: 2 });
  });
});

describe("쪽 번호", () => {
  it("약품이 없어도 한 쪽은 있다", () => {
    expect([0, 10, 11].map(pageCount)).toEqual([1, 1, 2]);
  });

  it("일곱 쪽까지는 모두, 더 많으면 양 끝과 지금 쪽 둘레만", () => {
    expect(pageNums(0, 7)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(pageNums(4, 9)).toEqual([0, GAP, 3, 4, 5, GAP, 8]);
    expect(pageNums(0, 9)).toEqual([0, 1, GAP, 8]);
  });
});
