import { CONFIG, PREVIEW_CONFIG } from "./config";
import { handle } from "./handler";
import { purgeCutoffs } from "./order";
import { messagePage } from "./pages";
import { d1Store } from "./store";

export default {
  async fetch(request, env) {
    const config = env.PREVIEW ? PREVIEW_CONFIG : CONFIG;
    try {
      return await handle(request, {
        config,
        store: d1Store(env.DB),
        adminPassword: env.ADMIN_PASSWORD,
        now: Date.now,
        newId: () => crypto.randomUUID(),
        allowOrder: async (key) => (await env.ORDER_LIMIT.limit({ key })).success,
      });
    } catch (error) {
      // 신청자 정보가 로그에 남지 않도록 오류 문구만 적는다
      console.error(JSON.stringify({ message: "request failed", error: error instanceof Error ? error.message : "unknown" }));
      return new Response(messagePage(config, "잠시 문제가 생겼어요", "조금 뒤에 다시 해 주세요."), {
        status: 500,
        headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
      });
    }
  },
  async scheduled(_controller, env) {
    await d1Store(env.DB).purge(purgeCutoffs(Date.now()));
  },
} satisfies ExportedHandler<Env>;
