import { describe, expect, it } from "vitest";
import { purgeCutoffs } from "./order";
import { BadOrderRow, rowToOrder } from "./store";

const ROW = {
  id: "order-1",
  plan: "personal",
  amount: 150_000,
  name: "김보건",
  email: "teacher@school.kr",
  school: "",
  depositor: "김보건",
  document: "none",
  status: "waiting",
  created_at: 1,
  paid_at: null,
};

describe("rowToOrder", () => {
  it("저장한 줄을 신청으로 바꾼다", () => {
    expect(rowToOrder(ROW)).toMatchObject({ id: "order-1", createdAt: 1, paidAt: null });
    expect(rowToOrder({ ...ROW, status: "paid", paid_at: 2 }).paidAt).toBe(2);
  });

  it.each([{ id: 1 }, { amount: "1" }, { status: "lost" }, { document: "x" }])("잘못된 줄은 거절한다: %o", (wrong) => {
    expect(() => rowToOrder({ ...ROW, ...wrong })).toThrow(BadOrderRow);
  });
});

it("입금하지 않은 신청은 30일, 나머지는 5년 뒤에 지운다", () => {
  const cutoffs = purgeCutoffs(Date.UTC(2032, 5, 30));
  expect(cutoffs.unpaidBefore).toBe(Date.UTC(2032, 4, 31));
  expect(cutoffs.allBefore).toBe(Date.UTC(2027, 5, 30));
});
