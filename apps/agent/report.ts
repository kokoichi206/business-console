import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { z } from "zod";

const config = z
  .object({
    CONSOLE_HOST: z.hostname(),
    CONSOLE_CLIENT_ID: z.string().min(1),
    CONSOLE_CLIENT_SECRET: z.string().min(1),
  })
  .parse(process.env);
const kind = z.enum(["game", "booth"]).parse(process.argv[2]);
const client = new Client({ name: "console-report", version: "1.0.0" });
try {
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [fileURLToPath(new URL("./index.ts", import.meta.url))],
      env: config,
    }),
  );
  const response = await client.callTool({
    name: "get_" + kind + "_monitor",
    arguments: {},
  });
  if (response.isError) throw Error("取得できませんでした");
  const [result] = z
    .tuple([z.object({ type: z.literal("text"), text: z.string() })])
    .parse(response.content);
  process.stdout.write(result.text + "\n");
} finally {
  await client.close();
}
