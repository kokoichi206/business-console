import { test } from "node:test";
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
void test("MCP の公開操作を読み取り 5 件に限定する", async () => {
  const client = new Client({ name: "test", version: "1" });
  try {
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: ["apps/agent/index.ts"],
        env: {
          CONSOLE_HOST: "example.org",
          CONSOLE_CLIENT_ID: "test",
          CONSOLE_CLIENT_SECRET: "test",
        },
      }),
    );
    const result = await client.listTools();
    assert.deepEqual(result.tools.map((t) => t.name).sort(), [
      "get_booth_monitor",
      "get_game_monitor",
      "get_metrics",
      "get_sync_status",
      "list_targets",
    ]);
  } finally {
    await client.close();
  }
});
