import { test } from "node:test";
import assert from "node:assert/strict";
import { ESLint } from "eslint";
void test("外部 JSON を unknown で受け取らない箇所を特定する", async () => {
  const eslint = new ESLint();
  const [report] = await eslint.lintText(
    [
      "declare const response: Response;",
      "const unchecked = await response.json();",
      "const checked: unknown = await response.json();",
      "const annotated: string = await response.json();",
      "const unrelated = await response.text();",
    ].join("\n"),
    { filePath: "apps/web/main.tsx" },
  );
  assert.deepEqual(
    report?.messages
      .filter((message) => message.ruleId === "console/require-parsed-json")
      .map((message) => message.line),
    [2, 4],
  );
});

void test("API から D1 の直接操作と DB パッケージの内部参照を禁止する", async () => {
  const [report] = await new ESLint().lintText(
    [
      'import { drizzle } from "drizzle-orm/d1";',
      'import { days } from "../../packages/db/src/schema.ts";',
      'declare const binding:import("@cloudflare/workers-types").D1Database;',
      'binding.prepare("SELECT 1");',
      'binding.exec("DELETE FROM publications");',
      'import { targets } from "@business-console/db";',
    ].join("\n"),
    { filePath: "apps/api/app.ts" },
  );
  assert.deepEqual(
    report?.messages
      .filter(
        (m) =>
          m.ruleId === "no-restricted-imports" ||
          m.ruleId === "console/require-db-package",
      )
      .map((m) => m.line),
    [1, 2, 4, 5],
  );
});
