import { cleanup } from "@testing-library/react";
import { clearMocks } from "@tauri-apps/api/mocks";
import { afterEach, beforeEach, vi } from "vitest";

/** 모션은 시작하자마자 끝난 것으로 친다 */
class FinishedAnimation {
  finished = Promise.resolve(this);
  cancel = vi.fn();
  set onfinish(done: (() => void) | null) {
    if (done) queueMicrotask(done);
  }
}

/** jsdom에 없는 브라우저 기능. 움직임 줄이기를 켠 PC처럼 두어 테스트가 모션을 기다리지 않게 한다 */
beforeEach(() => {
  vi.stubGlobal(
    "matchMedia",
    vi.fn((query: string) => ({ matches: query.includes("reduced-motion"), addEventListener: vi.fn(), removeEventListener: vi.fn() })),
  );
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.scrollTo = vi.fn();
  Object.defineProperty(Element.prototype, "animate", { configurable: true, writable: true, value: vi.fn(() => new FinishedAnimation()) });
  Object.defineProperty(Element.prototype, "getAnimations", { configurable: true, writable: true, value: vi.fn(() => []) });
  localStorage.clear();
});

afterEach(() => {
  cleanup();
  clearMocks();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
