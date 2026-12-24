import { beforeEach, describe, expect, it } from "vitest";
import { PREVIEW_CONFIG } from "./config";
import { handle, type Deps } from "./handler";
import type { Order } from "./order";
import type { OrderStore } from "./store";

const ORIGIN = "https://example.test";
const NOW = Date.UTC(2027, 0, 5, 3);

function memoryStore(orders: Map<string, Order>): OrderStore {
  return {
    insert: async (order) => void orders.set(order.id, order),
    find: async (id) => orders.get(id) ?? null,
    list: async () => [...orders.values()],
    setStatus: async (id, status, now) => {
      const order = orders.get(id);
      if (!order) return false;
      orders.set(id, { ...order, status, paidAt: status === "paid" ? now : null });
      return true;
    },
    purge: async () => undefined,
  };
}

const VALID = {
  plan: "personal",
  name: "김보건",
  email: "teacher@school.kr",
  school: "",
  depositor: "김보건",
  document: "none",
  agree: "yes",
};

let orders: Map<string, Order>;
let deps: Deps;

beforeEach(() => {
  orders = new Map();
  deps = {
    store: memoryStore(orders),
    config: PREVIEW_CONFIG,
    adminPassword: "비밀",
    now: () => NOW,
    newId: () => "order-1",
    allowOrder: async () => true,
  };
});

const get = (path: string, headers = {}) => handle(new Request(ORIGIN + path, { headers }), deps);

function post(path: string, fields: Record<string, string>, headers: Record<string, string> = {}) {
  const body = new URLSearchParams(fields).toString();
  return handle(
    new Request(ORIGIN + path, {
      method: "POST",
      body,
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        "Content-Length": String(new TextEncoder().encode(body).length),
        ...headers,
      },
    }),
    deps,
  );
}

const login = (password: string) => ({
  Authorization: `Basic ${Buffer.from(`admin:${password}`).toString("base64")}`,
});

describe("신청", () => {
  it("신청하면 저장하고 계좌와 금액, 기한을 보여 준다", async () => {
    const created = await post("/orders", VALID);
    expect(created.status).toBe(303);
    expect(created.headers.get("Location")).toBe("/orders/order-1");
    expect(orders.get("order-1")).toMatchObject({ amount: 150_000, status: "waiting", createdAt: NOW });

    const text = await (await get("/orders/order-1")).text();
    expect(text).toContain("000-0000-0000-00");
    expect(text).toContain("150,000원");
    expect(text).toContain("2027년 1월 12일");
  });

  it("금액은 신청서가 아니라 서버의 요금표에서 정한다", async () => {
    await post("/orders", { ...VALID, plan: "school", school: "보듬초", amount: "1" });
    expect(orders.get("order-1")?.amount).toBe(300_000);
  });

  it.each([
    ["이름", { name: "" }, "이름을 40자"],
    ["이메일", { email: "teacher" }, "이메일 주소를 확인"],
    ["학교 구매의 학교", { plan: "school" }, "학교 이름이 필요"],
    ["너무 긴 학교", { school: "가".repeat(61) }, "60자 안으로"],
    ["입금자", { depositor: "" }, "입금자 이름을 40자"],
    ["이용권", { plan: "free" }, "이용권을 골라"],
    ["서류", { document: "constructor" }, "필요한 서류를 골라"],
  ])("%s이(가) 잘못되면 저장하지 않고 적은 값을 남긴다", async (_label, wrong, message) => {
    const response = await post("/orders", { ...VALID, ...wrong });
    const text = await response.text();
    expect(response.status).toBe(400);
    expect(text).toContain(message);
    expect(text).toContain('value="yes"');
    expect(orders.size).toBe(0);
  });

  it("동의하지 않으면 받지 않는다", async () => {
    const response = await post("/orders", { ...VALID, agree: "" });
    expect(response.status).toBe(400);
    expect(orders.size).toBe(0);
  });

  it("적은 값에 든 HTML은 글자로만 보인다", async () => {
    await post("/orders", { ...VALID, depositor: `<script>"'&` });
    const text = await (await get("/admin", login("비밀"))).text();
    expect(text).toContain("&lt;script&gt;&quot;&#39;&amp;");
    expect(text).not.toContain("<script>");
  });

  it("너무 자주 신청하면 막는다", async () => {
    deps.allowOrder = async () => false;
    expect((await post("/orders", VALID)).status).toBe(429);
  });

  it("너무 크거나 양식이 아닌 본문은 읽지 않는다", async () => {
    expect((await post("/orders", { ...VALID, name: "a".repeat(20_001) })).status).toBe(400);
    expect((await post("/orders", VALID, { "Content-Type": "text/plain" })).status).toBe(400);
  });

  it.each([
    ["계좌", { account: null }],
    ["사업자 정보", { business: null }],
    ["사업자 주소와 전화번호", { business: { ...PREVIEW_CONFIG.business!, address: null, phone: null } }],
  ])("%s가 없으면 신청을 받지 않는다", async (_label, missing) => {
    deps.config = { ...PREVIEW_CONFIG, ...missing };
    const home = await (await get("/")).text();
    expect(home).toContain("아직 신청을 받지 않아요");
    expect(home).not.toContain("<form");
    expect((await post("/orders", VALID)).status).toBe(403);
  });
});

describe("화면", () => {
  it("첫 화면에 사업자 정보와 가격이 있다", async () => {
    const text = await (await get("/")).text();
    expect(text).toContain("사업자등록번호 000-00-00000");
    expect(text).toContain("300,000원");
  });

  it("처리방침이 열리고, 없는 주소는 404다", async () => {
    expect(await (await get("/privacy")).text()).toContain("5년 동안 보관");
    expect((await get("/nope")).status).toBe(404);
    expect((await get("/orders/none")).status).toBe(404);
    expect((await handle(new Request(ORIGIN, { method: "PUT" }), deps)).status).toBe(404);
  });
});

describe("관리", () => {
  beforeEach(async () => {
    await post("/orders", { ...VALID, school: "보듬초" });
  });

  const setStatus = (status: string, headers: Record<string, string> = { Origin: ORIGIN }) =>
    post("/admin/orders/order-1", { status }, { ...login("비밀"), ...headers });

  it("비밀번호가 없거나 틀리면 신청을 보여 주지 않는다", async () => {
    for (const headers of [{}, login("틀림"), { Authorization: "Basic %%%" }]) {
      const response = await get("/admin", headers);
      expect(response.status).toBe(401);
      expect(await response.text()).not.toContain("teacher@school.kr");
    }
  });

  it("비밀번호를 정하지 않았으면 빈 비밀번호로도 열리지 않는다", async () => {
    deps.adminPassword = "";
    expect((await get("/admin", login(""))).status).toBe(401);
  });

  it("입금을 확인하면 신청 화면이 바뀌고 확인 메일 링크가 생긴다", async () => {
    expect((await setStatus("paid")).status).toBe(303);
    expect(await (await get("/orders/order-1")).text()).toContain("입금을 확인했어요");
    const text = await (await get("/admin", login("비밀"))).text();
    expect(text).toContain("mailto:teacher%40school.kr?subject=");
  });

  it("취소한 신청에는 계좌를 보여 주지 않는다", async () => {
    await setStatus("cancelled");
    const text = await (await get("/orders/order-1")).text();
    expect(text).toContain("취소된 신청이에요");
    expect(text).not.toContain("000-0000-0000-00");
  });

  it("다른 사이트에서 온 요청, 모르는 상태, 없는 신청은 바꾸지 않는다", async () => {
    expect((await setStatus("paid", { Origin: "https://evil.test" })).status).toBe(400);
    expect((await setStatus("free")).status).toBe(400);
    expect((await post("/admin/orders/none", { status: "paid" }, { ...login("비밀"), Origin: ORIGIN })).status).toBe(404);
    expect(orders.get("order-1")?.status).toBe("waiting");
    expect((await get("/admin/none", login("비밀"))).status).toBe(404);
  });
});
