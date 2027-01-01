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
void test("投稿用 MCP は連携設定や認証情報を扱わない", async () => {
  const client = new Client({ name: "publisher-test", version: "1" });
  try {
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: ["apps/agent/publisher.ts"],
        env: {
          CONSOLE_HOST: "example.org",
          PUBLISHER_CLIENT_ID: "test",
          PUBLISHER_CLIENT_SECRET: "test",
        },
      }),
    );
    const tools = await client.listTools();
    assert.deepEqual(tools.tools.map((t) => t.name).sort(), [
      "cancel_publication",
      "compare_publications",
      "get_publication_metrics",
      "list_publication_accounts",
      "list_publications",
      "schedule_publication",
    ]);
    const response = await client.callTool({
      name: "schedule_publication",
      arguments: {
        account: "sample",
        external_key: "post-a",
        text: "demo {{link}}",
        landing_url: "https://example.org/",
        scheduled_at: "2030-01-01T00:00:00Z",
        video: "../private.mp4",
      },
    });
    assert.equal(response.isError, true);
  } finally {
    await client.close();
  }
});
