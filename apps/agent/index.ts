import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
const config = z
  .object({
    CONSOLE_HOST: z.hostname(),
    CONSOLE_CLIENT_ID: z.string().min(1),
    CONSOLE_CLIENT_SECRET: z.string().min(1),
  })
  .parse(process.env);
const server = new McpServer({ name: "business-console", version: "1.0.0" });
async function read(
  path: "targets" | "metrics" | "status" | "game-monitor" | "booth-monitor",
  query?: { channel: string; target: string },
) {
  const url = new URL("https://" + config.CONSOLE_HOST + "/agent/" + path);
  if (query) url.search = new URLSearchParams(query).toString();
  const response = await fetch(url, {
    headers: {
      "CF-Access-Client-Id": config.CONSOLE_CLIENT_ID,
      "CF-Access-Client-Secret": config.CONSOLE_CLIENT_SECRET,
    },
    redirect: "error",
    signal: AbortSignal.timeout(10000),
  });
  if (
    !response.ok ||
    !response.headers.get("Content-Type")?.startsWith("application/json")
  )
    throw new Error("取得できませんでした");
  return { content: [{ type: "text" as const, text: await response.text() }] };
}
server.registerTool("list_targets", { description: "媒体と対象の一覧" }, () =>
  read("targets"),
);
server.registerTool(
  "get_metrics",
  {
    description: "対象別の直近 100 件の累計観測値",
    inputSchema: { channel: z.string(), target: z.string() },
  },
  (query) => read("metrics", query),
);
server.registerTool(
  "get_sync_status",
  { description: "最新の観測日時と稼働中の版" },
  () => read("status"),
);
server.registerTool(
  "get_game_monitor",
  {
    description:
      "ゲーム全体の直近 30 分の人数とタイトル別速報、ひとくちの開始・終了・共有・回答集計。タイトルはパスと区別します。",
  },
  () => read("game-monitor"),
);
server.registerTool(
  "get_booth_monitor",
  { description: "BOOTH の無料版・有料版の日時別表示と流入経路" },
  () => read("booth-monitor"),
);
await server.connect(new StdioServerTransport());
