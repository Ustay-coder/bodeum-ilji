import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { failing, MED_SETTINGS, medicine, startBackend } from "../test/backend";
import type { Screen } from "./screens";
import { useLeaveGuard } from "./useLeaveGuard";
import { summarizeExpiry } from "./useMedicines";
import { useNavigation } from "./useNavigation";
import { useSidebarFold } from "./useSidebarFold";
import { useToast } from "./useToast";

describe("summarizeExpiry", () => {
  const TODAY = "2026-12-23";
  const meds = ["2026-12-20", "2027-01-05", "2027-06-01", null].map((expires_on, i) => ({ ...medicine(i, "가상정", 0), expires_on }));

  it("알림 기간 안의 약품과 그중 지난 약품을 센다", () => {
    expect(summarizeExpiry(meds, MED_SETTINGS, TODAY)).toEqual({ near: 2, expired: 1, alert: true });
  });
  it("오늘 나중에를 눌렀으면 세기만 하고 알리지 않는다", () => {
    expect(summarizeExpiry(meds, { ...MED_SETTINGS, snoozed_on: TODAY }, TODAY)).toEqual({ near: 2, expired: 1, alert: false });
  });
  it("알림을 껐거나 설정을 못 읽었으면 세지 않는다", () => {
    const none = { near: 0, expired: 0, alert: false };
    expect(summarizeExpiry(meds, { ...MED_SETTINGS, expiry_days: 0 }, TODAY)).toEqual(none);
    expect(summarizeExpiry(meds, null, TODAY)).toEqual(none);
  });
});

describe("useToast", () => {
  it("정한 시간이 지나면 닫힌다", () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useToast());
    act(() => result.current.showToast({ title: "하나", ms: 1000 }));
    act(() => vi.advanceTimersByTime(999));
    expect(result.current.toast?.title).toBe("하나");
    act(() => vi.advanceTimersByTime(1));
    expect(result.current.toast).toBeNull();
  });
  it("새 알림은 기다리던 알림을 대신한다", () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useToast());
    act(() => result.current.showToastAfter({ title: "나중", ms: 1000 }, 500));
    act(() => result.current.showToast({ title: "지금", ms: 5000 }));
    act(() => vi.advanceTimersByTime(2000));
    expect(result.current.toast?.title).toBe("지금");
  });
});

describe("useNavigation", () => {
  it("같은 메뉴를 다시 열면 들어올 때의 값을 지킨다", () => {
    const { result } = renderHook(() => useNavigation());
    act(() => result.current.go({ kind: "students", year: 2027 }));
    act(() => result.current.openPage("students"));
    expect(result.current.screen).toEqual({ kind: "students", year: 2027 });
    act(() => result.current.openPage("logs"));
    act(() => result.current.openPage("students"));
    expect(result.current.screen).toEqual({ kind: "students" });
  });
  it("막 저장한 기록의 빛은 다른 화면으로 가면 잊는다", () => {
    const { result } = renderHook(() => useNavigation());
    act(() => result.current.openSavedLogs([7]));
    expect(result.current.highlight).toEqual([7]);
    act(() => result.current.openPage("logs"));
    expect(result.current.highlight).toEqual([]);
  });
  it.each([
    ["못 읽으면", failing],
    ["이미 없으면", () => []],
  ])("학생을 %s 학생 고르기부터 시작한다", async (_, students_get) => {
    startBackend({ students_get });
    const { result } = renderHook(() => useNavigation());
    act(() => result.current.newRecordFor(1));
    await waitFor(() => expect(result.current.screen).toEqual({ kind: "record", n: 1, students: undefined }));
  });
});

describe("useLeaveGuard", () => {
  const setup = () => {
    const open = vi.fn();
    const showToast = vi.fn();
    const { result } = renderHook(() => useLeaveGuard(open, showToast));
    return { open, showToast, result };
  };

  it("단계 화면이 아니면 바로 옮긴다", async () => {
    const { open, result } = setup();
    await act(async () => result.current.navigate("logs"));
    expect(open).toHaveBeenCalledWith("logs");
  });
  it("쓴 것이 없는 새 상담에서 새 상담을 누르면 그대로 둔다", async () => {
    const { open, result } = setup();
    result.current.leaveRef.current = { out: () => Promise.resolve("idle") };
    await act(async () => result.current.navigate("new"));
    expect(open).not.toHaveBeenCalled();
    await act(async () => result.current.navigate("logs"));
    expect(open).toHaveBeenCalledWith("logs");
  });
  it("저장을 기다리는 동안 화면이 이미 바뀌었으면 옮기지 않는다", async () => {
    const { open, showToast, result } = setup();
    result.current.leaveRef.current = {
      out: async () => {
        result.current.leaveRef.current = null;
        return "saved";
      },
    };
    await act(async () => result.current.navigate("logs"));
    expect(open).not.toHaveBeenCalled();
    expect(showToast).not.toHaveBeenCalled();
  });
});

describe("useSidebarFold", () => {
  const setup = () => {
    const stage = document.createElement("div");
    stage.innerHTML = '<header class="rec-top"></header>';
    const ref = { current: stage };
    const initialProps: { screen: Screen } = { screen: { kind: "record", n: 1 } };
    const animate = vi.mocked(stage.children[0].animate);
    return { animate, ...renderHook(({ screen }) => useSidebarFold(screen, ref), { initialProps }) };
  };
  const allowMotion = () => vi.stubGlobal("matchMedia", () => ({ matches: false }));

  it("학생을 고르면 접히고, 단계 표시가 미끄러진다", () => {
    allowMotion();
    const { result, animate } = setup();
    act(() => result.current.onRecordStep(1));
    expect(result.current.folded).toBe(true);
    expect(animate).toHaveBeenCalledWith([{ transform: "translateX(88px)" }, { transform: "none" }], expect.anything());
  });
  it("움직임 줄이기를 켰거나 직접 접었으면 미끄러지지 않는다", () => {
    const { result, animate } = setup();
    act(() => result.current.onRecordStep(1));
    allowMotion();
    act(() => result.current.toggleFold());
    expect(result.current.folded).toBe(false);
    expect(animate).not.toHaveBeenCalled();
  });
  it("직접 접은 상태는 다음에 켤 때도 남는다", () => {
    const first = setup();
    act(() => first.result.current.toggleFold());
    expect(setup().result.current.folded).toBe(true);
  });
});
