import { isAdmin } from "./auth";
import type { SiteConfig } from "./config";
import { isStatus, parseOrder } from "./order";
import { homePage, isOpen } from "./orderForm";
import { adminPage, messagePage, orderPage, privacyPage } from "./pages";
import type { OrderStore } from "./store";

export interface Deps {
  store: OrderStore;
  config: SiteConfig;
  adminPassword: string;
  now: () => number;
  newId: () => string;
  /** 같은 곳에서 너무 자주 신청하면 false */
  allowOrder: (clientIp: string) => Promise<boolean>;
}

/** 신청서는 몇백 바이트다. 이보다 크면 읽지 않는다. */
const MAX_BODY_BYTES = 20_000;

const HEADERS = {
  "Content-Type": "text/html; charset=utf-8",
  "Cache-Control": "no-store",
  "Content-Security-Policy":
    "default-src 'none'; style-src 'self'; script-src 'self'; img-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
  // 신청 화면 주소를 아는 사람은 내용을 볼 수 있으므로 다른 사이트에 주소를 넘기지 않는다
  "Referrer-Policy": "same-origin",
  "X-Content-Type-Options": "nosniff",
};

const page = (body: string, status = 200, extra: Record<string, string> = {}) =>
  new Response(body, { status, headers: { ...HEADERS, ...extra } });

const redirect = (location: string) => new Response(null, { status: 303, headers: { Location: location } });

const notFound = ({ config }: Deps) =>
  page(messagePage(config, "화면을 찾을 수 없어요", "주소를 다시 확인해 주세요."), 404);

async function readForm(request: Request): Promise<FormData | null> {
  const length = Number(request.headers.get("Content-Length") ?? Number.NaN);
  if (!(length <= MAX_BODY_BYTES)) return null;
  try {
    return await request.formData();
  } catch {
    // 양식이 아닌 본문. 부른 쪽에서 400으로 답한다
    return null;
  }
}

const badForm = ({ config }: Deps) =>
  page(messagePage(config, "신청서를 읽지 못했어요", "신청 화면에서 다시 보내 주세요."), 400);

async function createOrder(request: Request, deps: Deps): Promise<Response> {
  const { config, store } = deps;
  if (!isOpen(config)) return page(homePage(config), 403);
  if (!(await deps.allowOrder(request.headers.get("CF-Connecting-IP") ?? ""))) {
    return page(messagePage(config, "잠시 뒤에 다시 해 주세요", "짧은 시간에 신청이 너무 많이 들어왔어요."), 429);
  }
  const form = await readForm(request);
  if (!form) return badForm(deps);
  const parsed = parseOrder(form, config.plans);
  if (!parsed.ok) return page(homePage(config, parsed.fields, parsed.errors), 400);
  const id = deps.newId();
  await store.insert({
    ...parsed.request,
    id,
    amount: parsed.plan.amount,
    status: "waiting",
    createdAt: deps.now(),
    paidAt: null,
  });
  return redirect(`/orders/${id}`);
}

async function showOrder(id: string, deps: Deps): Promise<Response> {
  const order = await deps.store.find(id);
  return order ? page(orderPage(deps.config, order)) : notFound(deps);
}

async function changeStatus(request: Request, id: string, deps: Deps): Promise<Response> {
  const form = await readForm(request);
  const status = form?.get("status");
  if (typeof status !== "string" || !isStatus(status)) return badForm(deps);
  return (await deps.store.setStatus(id, status, deps.now())) ? redirect("/admin") : notFound(deps);
}

async function admin(request: Request, url: URL, deps: Deps): Promise<Response> {
  if (!(await isAdmin(request, deps.adminPassword))) {
    return page(messagePage(deps.config, "관리자만 볼 수 있어요", "비밀번호를 확인해 주세요."), 401, {
      "WWW-Authenticate": 'Basic realm="bodeum-ilji", charset="UTF-8"',
    });
  }
  if (request.method === "GET" && url.pathname === "/admin") {
    return page(adminPage(deps.config, await deps.store.list(), url.origin));
  }
  const id = /^\/admin\/orders\/([\w-]+)$/.exec(url.pathname)?.[1];
  if (request.method !== "POST" || !id) return notFound(deps);
  // 브라우저가 비밀번호를 기억하므로, 다른 사이트가 대신 누르는 것을 막는다
  if (request.headers.get("Origin") !== url.origin) return badForm(deps);
  return changeStatus(request, id, deps);
}

export async function handle(request: Request, deps: Deps): Promise<Response> {
  const url = new URL(request.url);
  if (url.pathname === "/admin" || url.pathname.startsWith("/admin/")) return admin(request, url, deps);
  if (request.method === "POST" && url.pathname === "/orders") return createOrder(request, deps);
  if (request.method !== "GET") return notFound(deps);
  if (url.pathname === "/") return page(homePage(deps.config));
  if (url.pathname === "/privacy") return page(privacyPage(deps.config));
  const id = /^\/orders\/([\w-]+)$/.exec(url.pathname)?.[1];
  return id ? showOrder(id, deps) : notFound(deps);
}
