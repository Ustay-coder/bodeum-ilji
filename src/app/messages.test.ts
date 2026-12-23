import { expect, it } from "vitest";
import {
  firstRosterToast,
  medicinesImportedToast,
  recordEditedToast,
  recordSavedToast,
  recordsImportedToast,
  rosterToast,
  transportSavedToast,
} from "./messages";

const roster = { count: 28, linked: 0, year: 2027, names: ["가상하늘"] };

it("여러 학생 상담은 첫 학생과 나머지 수로 말한다", () => {
  expect(recordSavedToast({ names: ["가상하늘"], recordIds: [1] }).title).toBe("가상하늘 학생 상담을 저장했어요");
  expect(recordSavedToast({ names: ["가상하늘", "가상바다", "가상별"], recordIds: [1, 2, 3] }).title).toBe("가상하늘 외 2명 학생 상담을 저장했어요");
});

it("작년 기록과 이어진 학생이 있으면 그 수를 먼저 알린다", () => {
  expect(rosterToast(roster).detail).toBe("학생 명부에서 확인할 수 있어요");
  expect(rosterToast({ ...roster, linked: 5 }).detail).toBe("작년 기록과 이어진 학생 5명");
  expect(firstRosterToast(roster).detail).toBe("이제 첫 상담을 기록해 보세요");
});

it("고친 것이 없으면 없다고 말한다", () => {
  expect(recordEditedToast([]).title).toBe("바뀐 내용이 없어요");
  expect(recordEditedToast(["cc"]).title).toBe("기록을 고쳤어요");
});

it("가져온 결과에 새로 생긴 것이 있을 때만 나눠 말한다", () => {
  expect(recordsImportedToast({ records: 1234, students: 0 })).toMatchObject({
    title: "상담 기록 1,234건을 가져왔어요",
    detail: "설정 › 기존 기록 가져오기에서 되돌릴 수 있어요",
  });
  expect(medicinesImportedToast({ created: 3, updated: 0 }).detail).toBeUndefined();
  expect(medicinesImportedToast({ created: 3, updated: 2 }).detail).toBe("새 약품 3 · 수량을 바꾼 약품 2");
});

it("후송 결과를 적었으면 학생 이름만 보인다", () => {
  expect(transportSavedToast({ student_name: "가상하늘", result: "귀가" }).detail).toBe("가상하늘");
  expect(transportSavedToast({ student_name: "가상하늘", result: " " }).detail).toContain("결과는 다녀온 뒤");
});
