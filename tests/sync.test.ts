import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { build } from "esbuild";
import { Miniflare, Response, convertV4MiniflareOptions } from "miniflare";
import { z } from "zod";
const { compatibility_date } = z
  .object({ compatibility_date: z.string() })
  .parse(JSON.parse(readFileSync("wrangler.json", "utf8")));

void test("Worker で日別の複数ページを保存し欠測を補完して認可失敗時も保持する", async () => {
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const config = {
    property: "123",
    host: "example.com",
    email: "demo@example.com",
    key: privateKey.export({ type: "pkcs8", format: "pem" }),
  };
  const bundle = await build({
    entryPoints: ["apps/api/index.ts"],
    bundle: true,
    format: "esm",
    write: false,
  });
  const script = bundle.outputFiles[0]?.text;
  assert(script);
  let calls = 0,
    bad = true,
    denied = false;
  const mf = new Miniflare(
    convertV4MiniflareOptions({
      modules: true,
      script,
      compatibilityDate: compatibility_date,
      d1Databases: ["DB"],
      bindings: { ANALYTICS: JSON.stringify(config) },
      outboundService: async (req) => {
        if (req.url === "https://oauth2.googleapis.com/token")
          return Response.json({ access_token: "dummy" });
        assert.equal(
          req.url,
          "https://analyticsdata.googleapis.com/v1beta/properties/123:runReport",
        );
        const json: unknown = await req.json();
        const q = z
          .object({
            dateRanges: z.tuple([z.object({ startDate: z.string() })]),
            offset: z.string(),
          })
          .parse(json);
        const day = q.dateRanges[0].startDate.replaceAll("-", "");
        calls++;
        if (denied) return new Response("", { status: 403 });
        return Response.json({
          metadata: {
            timeZone: "Asia/Tokyo",
            subjectToThresholding: bad && calls === 1,
          },
          rowCount: 2,
          rows: [
            {
              dimensionValues: [day + "000" + q.offset, "/demo/", "Direct"].map(
                (value) => ({ value }),
              ),
              metricValues: [{ value: "2" }],
            },
          ],
        });
      },
    }),
  );
  try {
    const db = await mf.getD1Database("DB");
    for (const sql of readFileSync("migrations/0002_analytics.sql", "utf8")
      .split(";")
      .filter((x) => x.trim()))
      await db.prepare(sql).run();
    const worker = await mf.getWorker();
    const run = async () => {
      calls = 0;
      const task = worker.scheduled({ cron: "17 * * * *" });
      assert.equal((await task).outcome, bad || denied ? "exception" : "ok");
      const row = await db
        .prepare("SELECT finished,error FROM analytics_runs")
        .first();
      assert(row?.finished);
      const n = await db
        .prepare(
          "SELECT count(*) AS n FROM analytics_days WHERE json_array_length(payload)=2",
        )
        .first("n");
      return { n, error: row.error };
    };
    assert.equal((await run()).n, 8);
    bad = false;
    for (let i = 0; i < 5; i++) assert.equal((await run()).error, null);
    assert.equal((await run()).n, 28);
    denied = true;
    assert.deepEqual(await run(), { n: 28, error: "Google HTTP 403" });
  } finally {
    await mf.dispose();
  }
});
