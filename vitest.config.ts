import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: [
      {
        plugins: [react()],
        test: {
          name: "app",
          environment: "jsdom",
          include: ["src/**/*.test.{ts,tsx}"],
          setupFiles: ["src/test/setup.ts"],
        },
      },
      // 이용권 신청 페이지. 브라우저가 아니라 Cloudflare Workers에서 돈다
      { test: { name: "site", environment: "node", include: ["site/src/**/*.test.ts"] } },
    ],
    coverage: {
      // 테스트가 불러오지 않은 화면도 분모에 넣어, 덮인 비율을 그대로 보여 준다
      include: ["src/**/*.{ts,tsx}", "site/src/**/*.ts"],
      exclude: ["src/test/**", "**/*.test.{ts,tsx}", "src/main.tsx", "site/src/index.ts"],
    },
  },
});
