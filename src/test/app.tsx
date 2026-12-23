// 앱 전체를 띄워 사람처럼 누르고 읽는 도우미
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import App from "../App";
import { startBackend, type Handlers } from "./backend";

export const button = (name: string | RegExp) => screen.findByRole("button", { name });
export const press = async (name: string | RegExp) => fireEvent.click(await button(name));
export const key = (k: string, init: KeyboardEventInit = {}) => fireEvent.keyDown(document.activeElement ?? document.body, { key: k, ...init });
export const heading = (name: string | RegExp) => screen.findByRole("heading", { name });
/** 알림. 화면마다 다른 role=status가 있어 글자로 찾는다 */
export const toast = (title: string | RegExp) => screen.findByText(title, { selector: ".t1" });
export const menu = () => screen.getByRole("navigation");
export const openMenu = (label: string) => fireEvent.click(within(menu()).getByText(label));
export const currentMenu = () => menu().querySelector("[aria-current=page]")?.textContent;
export const isFolded = () => document.querySelector(".side-slot")?.classList.contains("folded");

/** 앱을 켜고 첫 화면(상담 기록 ①)이 뜰 때까지 기다린다 */
export async function openApp(handlers: Handlers = {}) {
  const calls = startBackend(handlers);
  render(<App />);
  await heading(/누구를 상담/);
  return calls;
}
export const pickStudent = async (name = "가상하늘") => fireEvent.click(await screen.findByRole("option", { name: new RegExp(name) }));
export const type = async (label: string, value: string) =>
  fireEvent.change(await screen.findByLabelText(label, { selector: "input, textarea" }), { target: { value } });

export async function pickSheet() {
  fireEvent.click(await waitFor(() => document.querySelector<HTMLElement>(".drop") ?? Promise.reject(new Error("파일 놓는 곳이 없음"))));
  await heading(/열을 자동으로 찾았어요/);
  await press(/맞아요, 다음/);
}

/** 이름 없이 모양으로만 찾을 수 있는 것을 누른다. 없으면 테스트가 그 자리에서 실패한다 */
export function clickOn(selector: string) {
  const el = document.querySelector<HTMLElement>(selector);
  if (!el) throw new Error(`${selector}을(를) 찾지 못함`);
  fireEvent.click(el);
}
