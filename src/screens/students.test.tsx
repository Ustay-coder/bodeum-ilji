// 학생 명부: 찾기, 고치기, 한 명 추가, 지난 학년도 잇기
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { currentSchoolYear, type RosterRow, type Student } from "../api";
import { button, heading, openApp, openMenu, press, toast, type } from "../test/app";
import { failing, STUDENTS, type Handlers } from "../test/backend";

const YEAR = currentSchoolYear();
const student = (id: number, name: string, over: Partial<Student> = {}): Student => ({ ...STUDENTS[0], id, name, number: id, ...over });
const row = (s: Student, chosung: string, over: Partial<RosterRow> = {}): RosterRow => ({ student: s, chosung, count: 0, last_at: null, last_complaint: null, ...over });

const SKY = student(1, "가상하늘");
const ROSTER = [
  row(SKY, "ㄱㅅㅎㄴ", { count: 2, last_at: new Date(2026, 11, 3).getTime(), last_complaint: "두통" }),
  row(student(2, "가상바다"), "ㄱㅅㅂㄷ"),
  row(student(15, "가상구름", { grade: 3, class_no: 12, sex: "M" }), "ㄱㅅㄱㄹ"),
  row(student(9, "가상별", { grade: null, class_no: null, number: null, sex: null }), "ㄱㅅㅂ"),
];
const PREVIOUS = student(101, "가상하늘", { school_year: YEAR - 1, grade: 1, number: 4 });
const OTHER = student(102, "가상하늘", { school_year: YEAR - 1, grade: 1, number: 8 });

async function openRoster(handlers: Handlers = {}) {
  const calls = await openApp({
    student_roster: () => ROSTER,
    student_history: () => ({ student: SKY, records: [], past: [] }),
    student_link_options: () => ({ current: null, options: [] }),
    ...handlers,
  });
  openMenu("학생 명부");
  await heading("학생 명부");
  return calls;
}
const names = () => [...document.querySelectorAll(".srow .nm")].map((n) => n.textContent);
const find = (q: string) => type("학생 찾기", q);
const openStudent = async (name: string) => {
  await waitFor(() => expect(names()).toContain(name));
  fireEvent.click(await button(new RegExp(name)));
  return screen.findByRole("dialog", { name: "학생" });
};

describe("찾기", () => {
  it("반마다 묶고 인원을 센다", async () => {
    await openRoster();
    await waitFor(() => expect(names()).toHaveLength(4));
    expect([...document.querySelectorAll(".dayh")].map((h) => h.textContent)).toEqual(["2학년 3반2명", "3학년 12반1명", "학년·반 없음1명"]);
    expect(document.querySelector(".srow")?.textContent).toContain("상담 2건최근 12. 3.");
  });

  it.each([
    ["바다", ["가상바다"]],
    ["ㅎㄴ", ["가상하늘"]],
    ["2-3-1", ["가상하늘"]],
    ["2 3 2", ["가상바다"]],
    ["2-3/2", ["가상바다"]],
    ["3-12/", ["가상구름"]],
    ["3", ["가상구름"]],
    ["23", ["가상하늘", "가상바다"]],
    ["232", ["가상바다"]],
    ["2302", ["가상바다"]],
    ["31215", ["가상구름"]],
    ["312151", []],
    ["-", []],
    ["/", []],
  ])("%s(으)로 찾으면 %j", async (q, expected) => {
    await openRoster();
    await waitFor(() => expect(names()).toHaveLength(4));
    await find(q);
    expect(names()).toEqual(expected);
  });

  it("학년 탭을 누르면 검색을 지우고 그 학년만 보인다", async () => {
    await openRoster();
    await find("없는이름");
    await screen.findByText("찾는 학생이 없어요");
    fireEvent.click(screen.getByRole("tab", { name: "3학년" }));
    expect(names()).toEqual(["가상구름"]);
    fireEvent.click(screen.getByRole("tab", { name: "6학년" }));
    await screen.findByText("이 학년에는 학생이 없어요");
  });

  it("학년도와 전출·졸업을 바꾸면 그 명부를 읽는다", async () => {
    const roster = vi.fn((args: Record<string, unknown>) => (args.inactive ? [] : ROSTER));
    await openRoster({
      student_roster: roster,
      school_years: () => [YEAR, YEAR - 1].map((school_year) => ({ school_year, enrolled: 4, inactive: 1 })),
    });
    await press(new RegExp(`${YEAR}학년도`));
    fireEvent.click(await screen.findByRole("option", { name: new RegExp(`${YEAR - 1}학년도`) }));
    await waitFor(() => expect(roster).toHaveBeenLastCalledWith({ schoolYear: YEAR - 1, inactive: false }));
    await press("전출·졸업 1명 보기");
    await screen.findByText("전출·졸업한 학생이 없어요");
    expect(roster).toHaveBeenLastCalledWith({ schoolYear: YEAR - 1, inactive: true });
    await button("재학생 보기");
  });

  it("이번 학년도 명부가 없으면 가장 최근 학년도를 연다", async () => {
    await openRoster({ school_years: () => [{ school_year: YEAR - 1, enrolled: 4, inactive: 0 }] });
    await button(new RegExp(`${YEAR - 1}학년도`));
  });

  it("명부가 없으면 가져오기나 한 명 추가를 권한다", async () => {
    await openRoster({ school_years: () => [], student_roster: () => [] });
    await screen.findByText("아직 명부가 없어요");
    await press("한 명 추가");
    await screen.findByRole("dialog");
    await press("닫기");
    await press("엑셀 명부 가져오기");
    await waitFor(() => expect(document.querySelector(".drop")).not.toBeNull());
  });

  it("명부를 읽지 못하면 알린다", async () => {
    await openRoster({ student_roster: failing });
    expect((await screen.findByRole("alert")).textContent).toContain("명부를 불러오지 못했어요");
  });
});

describe("학생 패널", () => {
  it("정보를 고치고 전출로 바꾼다", async () => {
    const update = vi.fn(() => SKY);
    const setStatus = vi.fn(() => ({ ...SKY, status: "transferred" }));
    await openRoster({ student_update: update, student_set_status: setStatus });
    const panel = await openStudent("가상하늘");
    expect(panel.textContent).toContain("최근 12. 3. · 두통");
    await press(/고치기/);
    await type("번호", "1x7");
    fireEvent.click(within(panel).getByRole("radio", { name: "여" }));
    fireEvent.click(within(panel).getByRole("radio", { name: "전출" }));
    fireEvent.keyDown(screen.getByLabelText("번호"), { key: "Enter", ctrlKey: true });
    await toast("가상하늘 학생 정보를 고쳤어요");
    expect(update).toHaveBeenCalledWith({ id: 1, input: { school_year: SKY.school_year, grade: 2, class_no: 3, number: 17, name: "가상하늘", sex: null } });
    expect(setStatus).toHaveBeenCalledWith({ id: 1, status: "transferred" });
    await screen.findByText(/전출으로 바꿨어요|전출로 바꿨어요/);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it.each([
    ["이름", " ", "이름을 넣어 주세요."],
    ["학년", "9", "학년은 1~6 사이로 넣어 주세요."],
    ["반", "31", "반은 1~30 사이로 넣어 주세요."],
    ["번호", "0", "번호는 1~99 사이로 넣어 주세요."],
  ])("%s이(가) %j이면 저장하지 않고 알린다", async (label, value, message) => {
    const calls = await openRoster();
    await openStudent("가상하늘");
    await press(/고치기/);
    await type(label, value);
    await press(/저장/);
    await screen.findByText(message);
    expect(calls).not.toContain("student_update");
  });

  it("같은 자리 학생이 있으면 그 까닭을, 아니면 다시 하라고 말한다", async () => {
    let error: unknown = { code: "DUPLICATE_STUDENT", student_id: 2 };
    await openRoster({
      student_update: () => {
        throw error;
      },
    });
    await openStudent("가상하늘");
    await press(/고치기/);
    await press(/저장/);
    await screen.findByText("같은 학년·반·번호 학생이 이미 있어요.");
    error = { code: "STORAGE" };
    await press(/저장/);
    await screen.findByText("저장하지 못했어요. 다시 해 주세요.");
    await press("취소");
    await button(/고치기/);
  });

  it("상담 이력으로 간다", async () => {
    await openRoster();
    await openStudent("가상하늘");
    await press(/상담 이력 보기/);
    await button(/이 학생 새 상담/);
  });

  it("잘못 이은 지난 학년도 학생을 바꾼다", async () => {
    const relink = vi.fn(() => SKY);
    await openRoster({
      student_history: () => ({ student: SKY, records: [], past: [PREVIOUS] }),
      student_link_options: () => ({ current: PREVIOUS, options: [{ student: PREVIOUS, linked_to: SKY }, { student: OTHER, linked_to: ROSTER[1].student }] }),
      student_relink: relink,
    });
    const panel = await openStudent("가상하늘");
    await within(panel).findByText(`${YEAR - 1}학년도 1학년 3반 4번`);
    await press("바꾸기");
    expect((await button("저장")).hasAttribute("disabled")).toBe(true);
    fireEvent.click(within(panel).getByRole("radio", { name: /1학년 3반 8번/ }));
    await within(panel).findByText(/저장하면 2학년 3반 2번 가상바다 학생은 1학년 3반 4번 학생과 이어져요/);
    await press("저장");
    await waitFor(() => expect(relink).toHaveBeenCalledWith({ id: 1, prevId: 102 }));
    await button("바꾸기");
  });

  it("잇기를 바꾸지 못하면 알리고, 취소하면 접는다", async () => {
    await openRoster({ student_link_options: () => ({ current: PREVIOUS, options: [{ student: PREVIOUS, linked_to: null }] }), student_relink: failing });
    const panel = await openStudent("가상하늘");
    await press("바꾸기");
    fireEvent.click(within(panel).getByRole("radio", { name: /같은 학생이 없어요/ }));
    await press("저장");
    await screen.findByText("바꾸지 못했어요. 다시 해 주세요.");
    await press("취소");
    await button("바꾸기");
  });
});

describe("한 명 추가", () => {
  const openAdd = async (handlers: Handlers) => {
    await openRoster(handlers);
    await press(/학생 추가/);
    fireEvent.click(await screen.findByRole("menuitem", { name: /한 명 추가/ }));
    await screen.findByLabelText("이름");
  };

  it("이름만 넣어도 추가된다", async () => {
    const create = vi.fn(() => student(30, "가상새싹", { grade: 3 }));
    await openAdd({ student_create: create });
    await press(/^추가/);
    await screen.findByText("이름을 넣어 주세요.");
    await type("이름", " 가상새싹 ");
    fireEvent.keyDown(screen.getByLabelText("이름"), { key: "Enter" });
    await toast("가상새싹 학생을 추가했어요");
    expect(create).toHaveBeenCalledWith({ input: { school_year: YEAR, grade: null, class_no: null, number: null, name: "가상새싹", sex: null } });
    expect(screen.getByRole("tab", { name: "3학년" }).getAttribute("aria-selected")).toBe("true");
  });

  it("같은 자리 학생이 있으면 그 학생을 열 수 있다", async () => {
    await openAdd({
      student_create: () => {
        throw { code: "DUPLICATE_STUDENT", student_id: 2 };
      },
    });
    await type("이름", "가상새싹");
    await type("학년", "2");
    await type("반", "3");
    await type("번호", "2");
    await press(/^추가/);
    await screen.findByText(/2학년 3반 2번 학생이 이미 있어요/);
    await press("그 학생 보기");
    expect((await screen.findByRole("dialog", { name: "학생" })).textContent).toContain("가상바다");
  });

  it("추가하지 못하면 다시 하라고 말한다", async () => {
    await openAdd({ student_create: failing });
    await type("이름", "가상새싹");
    await press(/^추가/);
    await screen.findByText("추가하지 못했어요. 다시 해 주세요.");
  });
});
