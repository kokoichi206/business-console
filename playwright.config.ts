import { defineConfig } from "@playwright/test";
export default defineConfig({
  testMatch: "**/*.spec.ts",
  workers: 1,
  use: {
    baseURL: "http://127.0.0.1:8791",
    extraHTTPHeaders: { "Cf-Access-Jwt-Assertion": "owner" },
  },
  webServer: {
    command:
      "npx wrangler d1 migrations apply business-console --local && npx wrangler dev tests/local.ts --port 8791 --ip 127.0.0.1",
    port: 8791,
    timeout: 60000,
  },
});
