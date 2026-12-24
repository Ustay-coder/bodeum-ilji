// 설정 › 자료 백업: 자동 백업 켜기·바꾸기·끄기, 새 PC로 옮기기, 때맞춰 저장
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import App from "./App";
import { CHECK_EVERY_MS, FIRST_CHECK_MS } from "./app/useAutoBackup";
import type { AutoBackupStatus } from "./api";
import { openApp, openMenu, press, toast } from "./test/app";
import { BACKUP, failing, NO_BACKUP_DUE, startBackend, type Handlers } from "./test/backend";

const AUTO: AutoBackupStatus = { place: "USB", every_days: 1, last_at: BACKUP.at, connected: true, failed: false };

const unwritable = () => {
  throw { code: "FILE_UNWRITABLE" };
};

async function openBackup(handlers: Handlers = {}) {
  const calls = await openApp(handlers);
  openMenu("설정");
  await press(/자료 백업/);
  await screen.findByRole("heading", { name: "새 PC로 옮기기" });
  return calls;
}

describe("자동 백업", () => {
  it("저장할 곳과 주기를 고르면 켜고 바로 한 번 저장한다", async () => {
    let on: AutoBackupStatus | null = null;
    const calls = await openBackup({
      auto_backup_status: () => on,
      auto_backup_on: ({ place, days }) => {
        on = { ...AUTO, place: String(place), every_days: Number(days) };
      },
      auto_backup_run: () => BACKUP,
    });
    await press("자동 백업 켜기");
    const dialog = await screen.findByRole("dialog");
    await within(dialog).findByText("USB");
    fireEvent.click(within(dialog).getByRole("radio", { name: "3일마다" }));
    fireEvent.click(within(dialog).getByRole("button", { name: /켜고 백업하기/ }));
    await toast("자동 백업을 켰어요");
    expect(calls.indexOf("auto_backup_run")).toBeGreaterThan(calls.indexOf("auto_backup_on"));
    await screen.findByText("USB에 저장해요");
    expect(screen.getByRole("radio", { name: "3일마다" }).getAttribute("aria-checked")).toBe("true");
  });

  it("첫 저장이 안 되면 창에 이유를 보이고, 닫으면 켜진 상태가 보인다", async () => {
    let on: AutoBackupStatus | null = null;
    await openBackup({
      auto_backup_status: () => on,
      auto_backup_on: () => {
        on = { ...AUTO, last_at: null, failed: true };
      },
      auto_backup_run: unwritable,
    });
    await press("자동 백업 켜기");
    const dialog = await screen.findByRole("dialog");
    await within(dialog).findByText("USB");
    fireEvent.click(within(dialog).getByRole("button", { name: /켜고 백업하기/ }));
    await within(dialog).findByText(/여기에 저장하지 못했어요/);
    fireEvent.click(within(dialog).getByRole("button", { name: "취소" }));
    await screen.findByText(/아직 저장하지 않았어요 · 지난번에 저장하지 못했어요/);
  });

  it("주기를 바꾸고 끈다", async () => {
    let on: AutoBackupStatus | null = AUTO;
    await openBackup({
      auto_backup_status: () => on,
      auto_backup_every_set: ({ days }) => {
        on = { ...AUTO, every_days: Number(days) };
      },
      auto_backup_off: () => {
        on = null;
      },
    });
    fireEvent.click(await screen.findByRole("radio", { name: "7일마다" }));
    await toast("7일마다 저장할게요");
    fireEvent.click(screen.getAllByRole("button", { name: "끄기" })[0]);
    await toast("자동 백업을 껐어요");
    await screen.findByText("꺼져 있어요");
  });

  it("바꾸지 못하면 켜진 채로 두고 알린다", async () => {
    await openBackup({ auto_backup_status: () => AUTO, auto_backup_off: failing });
    await screen.findByText("USB에 저장해요");
    fireEvent.click(screen.getAllByRole("button", { name: "끄기" })[0]);
    await screen.findByText("바꾸지 못했어요. 다시 해 주세요.");
  });

  it("외장하드가 없으면 연결하면 저장한다고 알리고, 일지 목록 알림도 연결을 부탁한다", async () => {
    await openBackup({
      auto_backup_status: () => ({ ...AUTO, connected: false }),
      backup_status: () => ({ ...NO_BACKUP_DUE, last: BACKUP, due: true, days_since: 9, auto_on: true }),
    });
    await screen.findByText(/연결하면 저장해요/);
    openMenu("일지 목록");
    await screen.findByText(/자동 백업을 저장할 외장하드나 USB를 연결해 주세요/);
  });

  it("고른 폴더가 상담 기록과 같은 디스크면 경고하고, 저장할 수 없는 폴더면 다시 고르게 한다", async () => {
    let placeOf: Handlers[string] = unwritable;
    await openBackup({
      backup_places: () => [],
      backup_place_of: (args) => placeOf(args),
      "plugin:dialog|open": () => "C:/가상폴더",
    });
    await press("지금 백업하기");
    const dialog = within(await screen.findByRole("dialog"));
    await dialog.findByText(/USB나 외장하드를 꽂거나/);
    fireEvent.click(dialog.getByRole("button", { name: /다른 곳 고르기/ }));
    await dialog.findByText(/이 폴더에는 저장할 수 없어요/);
    placeOf = () => ({ dir: "C:/가상폴더", name: "가상폴더 (C:)", free: 5e8, removable: false, same_disk: true });
    fireEvent.click(dialog.getByRole("button", { name: /다른 곳 고르기/ }));
    await dialog.findByText(/상담 기록과 같은 디스크예요/);
    expect(dialog.queryByText(/이 폴더에는 저장할 수 없어요/)).toBeNull();
    fireEvent.click(dialog.getByRole("button", { name: /그래도 백업하기/ }));
    await toast("USB에 백업했어요");
  });

  it("설정에서 아래로 내려가 있어도 자료 백업은 맨 위부터 보인다", async () => {
    await openApp();
    openMenu("설정");
    await screen.findByRole("button", { name: /자료 백업/ });
    document.documentElement.scrollTop = 300;
    await press(/자료 백업/);
    await screen.findByRole("heading", { name: "새 PC로 옮기기" });
    expect(document.documentElement.scrollTop).toBe(0);
  });

  it("새 PC로 옮기기에서 바로 백업 창을 연다", async () => {
    await openBackup();
    await press("USB에 백업하기");
    await screen.findByRole("dialog", { name: /자료 백업하기/ });
  });
});

describe("때맞춰 저장하기", () => {
  afterEach(() => vi.useRealTimers());

  it("켠 뒤 잠시 있다가, 그 뒤로는 정한 간격마다 본다. 실패해도 창을 띄우지 않고 다시 해 본다", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const calls = startBackend({ auto_backup_run: unwritable });
    render(<App />);
    await screen.findByRole("heading", { name: /누구를 상담/ });
    const tries = () => calls.filter((c) => c === "auto_backup_run").length;
    expect(tries()).toBe(0);
    await act(() => vi.advanceTimersByTimeAsync(FIRST_CHECK_MS));
    expect(tries()).toBe(1);
    await act(() => vi.advanceTimersByTimeAsync(CHECK_EVERY_MS));
    await waitFor(() => expect(tries()).toBe(2));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
