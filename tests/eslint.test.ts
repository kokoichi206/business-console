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
