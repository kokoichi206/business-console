import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { build, type BuildOptions } from "esbuild";
import { z } from "zod";

const { define } = z
  .object({ define: z.record(z.string(), z.string()) })
  .parse(JSON.parse(readFileSync("wrangler.json", "utf8")));
export async function workerModules(
  entry: Pick<BuildOptions, "entryPoints" | "stdin">,
) {
  const wasm = "sql.js/dist/sql-wasm-browser.wasm";
  const bundle = await build({
    ...entry,
    bundle: true,
    format: "esm",
    write: false,
    define,
    external: [wasm],
  });
  const contents = bundle.outputFiles[0]?.text;
  assert(contents);
  return [
    { type: "ESModule" as const, path: "worker.mjs", contents },
    {
      type: "CompiledWasm" as const,
      path: wasm,
      contents: readFileSync("node_modules/" + wasm),
    },
  ];
}
