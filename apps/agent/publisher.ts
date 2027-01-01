import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { readFile, realpath, stat } from "node:fs/promises";
import { resolve, sep } from "node:path";
import { z } from "zod";
import {
  alias,
  postKey,
  schedule,
  maxVideo,
  report,
  checkpoint,
  publication,
} from "@business-console/contracts/social";
const config = z
  .object({
    CONSOLE_HOST: z.hostname(),
    PUBLISHER_CLIENT_ID: z.string().min(1),
    PUBLISHER_CLIENT_SECRET: z.string().min(1),
    PUBLICATION_VIDEO_DIR: z.string().min(1).optional(),
  })
  .parse(process.env);
const server = new McpServer({
  name: "business-console-publisher",
  version: "1.0.0",
});
function result(value: unknown, isError = false) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(value) }],
    isError,
  };
}
async function call(
  path: string,
  query?: Record<string, string>,
  body?: FormData | string,
) {
  const url = new URL("https://" + config.CONSOLE_HOST + "/publisher/" + path);
  if (query) url.search = new URLSearchParams(query).toString();
  const response = await fetch(url, {
    method: body ? "POST" : "GET",
    headers: {
      "CF-Access-Client-Id": config.PUBLISHER_CLIENT_ID,
      "CF-Access-Client-Secret": config.PUBLISHER_CLIENT_SECRET,
      ...(typeof body === "string"
        ? { "Content-Type": "application/json" }
        : {}),
    },
    body: body ?? null,
    redirect: "error",
    signal: AbortSignal.timeout(150000),
  });
  if (
    !response.ok ||
    !response.headers.get("content-type")?.startsWith("application/json")
  )
    throw Error(
      "Console HTTP " +
        response.status +
        "。予約結果は同じ external_key で確認してください",
    );
  const raw: unknown = await response.json();
  return raw;
}
server.registerTool(
  "list_publication_accounts",
  { description: "予約を許可された X アカウントと共通名" },
  async () => result(await call("accounts")),
);
server.registerTool(
  "list_publications",
  {
    description: "新しい順に 50 件の予約と実績",
    inputSchema: { account: alias, offset: z.int().nonnegative().optional() },
  },
  async ({ account, offset }) =>
    result(await call("posts", { account, offset: String(offset ?? 0) })),
);
server.registerTool(
  "get_publication_metrics",
  {
    description: "予約の状態と X の観測履歴。日時は Unix ミリ秒",
    inputSchema: postKey.shape,
  },
  async (input) => result(await call("detail", input)),
);
server.registerTool(
  "compare_publications",
  {
    description: "指定時間後の最初の実測値を比較。欠測は null",
    inputSchema: {
      account: alias,
      keys: z.array(postKey.shape.external_key).min(2).max(10),
      hours: z.literal([1, 3, 6, 12, 24, 48]),
    },
  },
  async ({ account, keys, hours }) => {
    return result(
      await Promise.all(
        keys.map(async (external_key) => {
          const { post, samples } = report.parse(
            await call("detail", { account, external_key }),
          );
          return {
            external_key,
            hours,
            sample: post.published
              ? (checkpoint(post.published, samples, hours) ?? null)
              : null,
          };
        }),
      ),
    );
  },
);
server.registerTool(
  "schedule_publication",
  {
    description:
      "X に 5 分以上先の予約を作成。本文に {{link}} を 1 回指定。動画は許可ディレクトリ内の相対パス。再試行時は同じ external_key と同じ内容を使う",
    inputSchema: { ...schedule.shape, video: z.string().optional() },
  },
  async ({ video, ...values }) => {
    const input = schedule.parse(values);
    const form = new FormData();
    if (video) {
      if (!config.PUBLICATION_VIDEO_DIR)
        throw Error("動画ディレクトリが未設定です");
      const root = await realpath(config.PUBLICATION_VIDEO_DIR);
      const path = await realpath(resolve(root, video));
      if (!path.startsWith(root + sep) || !path.endsWith(".mp4"))
        throw Error("許可された MP4 を指定してください");
      const info = await stat(path);
      if (!info.isFile() || info.size > maxVideo)
        throw Error("30 MiB 以内の動画を指定してください");
      form.set("input", JSON.stringify(input));
      form.set(
        "video",
        new Blob([await readFile(path)], { type: "video/mp4" }),
        "video.mp4",
      );
    }
    const post = publication.parse(
      await call("schedule", undefined, video ? form : JSON.stringify(input)),
    );
    return result(
      post,
      post.status !== "scheduled" && post.status !== "published",
    );
  },
);
server.registerTool(
  "cancel_publication",
  {
    description: "公開まで 2 分以上ある Buffer 予約を取り消す",
    inputSchema: postKey.shape,
  },
  async (input) =>
    result(await call("cancel", undefined, JSON.stringify(input))),
);
await server.connect(new StdioServerTransport());
