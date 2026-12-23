// 화면 사이를 오가는 앱 전체 동작. 각 화면 안의 일이 아니라, 끝낸 뒤 어디로 가고 무엇을 알리는지를 본다.
import { render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import App from "./App";
import { button, currentMenu, heading, isFolded, openApp, press, toast } from "./test/app";
import { BACKUP, failing, startBackend, STATUS } from "./test/backend";

describe("앱을 켤 때", () => {
  it("쓰던 PC면 새 상담 ①부터 연다", async () => {
    await openApp();
    expect(currentMenu()).toContain("새 상담");
    expect(isFolded()).toBe(false);
  });

  it("내부 명령에 연결하지 못하면 다시 실행하라고 알린다", async () => {
    startBackend({ app_status: failing });
    render(<App />);
    expect((await screen.findByRole("alert")).textContent).toContain("연결하지 못했습니다");
  });

  it("새 버전이 있으면 묻고, 다음에를 누르면 닫는다", async () => {
    await openApp({ update_check: () => ({ version: "10.0.0", current_version: "9.9.9", notes: null }) });
    await screen.findByText("새 버전이 있어요");
    await press(/다음에/);
    expect(screen.queryByText("새 버전이 있어요")).toBeNull();
  });

  it("기록이 안 열리면 복원만 할 수 있고, 되살리면 일지 목록으로 간다", async () => {
    let restored = false;
    startBackend({
      app_status: () => (restored ? STATUS : { ...STATUS, storage_ready: false, open_error: "DB_MISSING" }),
      restore_apply: () => {
        restored = true;
        return BACKUP;
      },
      "plugin:dialog|open": () => "E:/가상.bdm",
    });
    render(<App />);
    await heading("기록을 열 수 없어요");
    expect(screen.queryByRole("navigation")).toBeNull();
    await press("백업 파일 고르기");
    await waitFor(async () => expect((await button(/복원하기/)).hasAttribute("disabled")).toBe(false));
    await press(/복원하기/);
    await toast("백업 파일로 되살렸어요");
    expect(currentMenu()).toContain("일지 목록");
  });
});

describe("처음 실행", () => {
  const first = { app_status: () => ({ ...STATUS, initialized: false, has_records: false }) };

  it("명부 없이 시작하면 상담 기록 ①로 가고 준비가 끝났다고 알린다", async () => {
    const calls = startBackend(first);
    render(<App />);
    await press(/시작하기/);
    expect(screen.queryByRole("navigation")).toBeNull();
    expect(document.querySelector(".aura")).not.toBeNull();
    await press(/명부 없이/);
    await screen.findByText("준비됐어요");
    await heading(/누구를 상담/);
    expect(document.querySelector(".aura")).toBeNull();
    expect(calls).toContain("onboarding_done");
    await waitFor(() => toast("준비가 끝났어요"), { timeout: 3000 });
  });

  it("백업 파일로 시작하려다 닫으면 시작 화면으로 돌아온다", async () => {
    startBackend(first);
    render(<App />);
    await press(/백업 파일이 있나요/);
    await heading("백업 파일로 되살려요");
    await press("닫기");
    await heading("보듬일지");
  });
});
