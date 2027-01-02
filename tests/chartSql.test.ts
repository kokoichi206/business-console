import { z } from "zod";
import { comparison } from "../apps/web/features/bi/examples.ts";
import { applyTestMigrations } from "@business-console/db/testing";
import { generateKeyPairSync } from "node:crypto";
import {
  Miniflare,
  Response as WorkerResponse,
  convertV4MiniflareOptions,
} from "miniflare";
import { workerModules } from "./workerModules.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { bigQueryChart } from "../apps/api/warehouse.ts";
import { ChartError } from "../apps/api/chartSql.ts";

const cfg = { project: "demo", property: "123" };
const checked = {
  statementType: "SELECT",
  schema: { fields: [{ type: "INTEGER" }] },
};
void test("BigQuery の検査結果で読み取りを確認できなければ実行しない", async (t) => {
  let response: unknown;
  const probe = t.mock.method(
    globalThis,
    "fetch",
    (url: string, init: { body: string }) => {
      assert.match(url, /\/jobs$/);
      assert.match(init.body, /"dryRun":true/);
      return Response.json({ statistics: { query: response } });
    },
  );
  for (const text of [
    "UPDATE t SET n=1",
    "DELETE FROM t",
    "SELECT 1; DELETE FROM t",
    "SELECT * FROM EXTERNAL_QUERY('x','y')",
  ]) {
    await assert.rejects(bigQueryChart(cfg, "token", text), /SELECT/);
  }
  assert.equal(probe.mock.callCount(), 0);
  const table = {
    projectId: cfg.project,
    datasetId: "analytics_reports",
    tableId: "minute_events",
  };
  for (response of [
    {},
    ...["SCRIPT", "UPDATE", "DELETE", "INSERT", "CREATE_TABLE_AS_SELECT"].map(
      (statementType) => ({ ...checked, statementType }),
    ),
    { ...checked, referencedRoutines: [{}] },
    {
      ...checked,
      referencedTables: [table, { ...table, projectId: "unknown" }],
    },
    { ...checked, referencedTables: [{ ...table, datasetId: "other" }] },
    { ...checked, schema: { fields: [{ type: "STRING" }] } },
  ]) {
    await assert.rejects(bigQueryChart(cfg, "token", "SELECT 1"), ChartError);
  }
});
void test("BigQuery では検査した SELECT と処理上限をそのまま実行する", async (t) => {
  const query = {
    query: "SELECT * FROM (\nSELECT 42\n) AS chart_rows LIMIT 721",
    useLegacySql: false,
    maximumBytesBilled: "536870912",
  };
  let type: string;
  const probe = t.mock.method(
    globalThis,
    "fetch",
    (url: string, init: { body: string }) => {
      const body: unknown = JSON.parse(init.body);
      if (url.endsWith("/jobs")) {
        assert.partialDeepStrictEqual(body, {
          configuration: { dryRun: true, query },
        });
        return Response.json({
          statistics: { query: { ...checked, schema: { fields: [{ type }] } } },
        });
      }
      assert.match(url, /\/queries$/);
      assert.partialDeepStrictEqual(body, query);
      return Response.json({
        jobComplete: true,
        totalRows: "1",
        totalBytesProcessed: "0",
        rows: [{ f: [{ v: "42" }] }],
      });
    },
  );
  for (type of ["INTEGER", "INT64", "FLOAT", "FLOAT64"]) {
    const { data } = await bigQueryChart(cfg, "token", "SELECT 42;");
    assert.deepEqual(data, [{ label: "合計", value: 42 }]);
  }
  assert.equal(probe.mock.callCount(), 8);
});

void test("Worker の本人用プレビューで BigQuery の検査と実行に成功し転送先へ認証を渡さない", async () => {
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const reader = {
    ...cfg,
    email: "reader@example.com",
    host: "example.org",
    first: "2026-01-01",
    key: privateKey.export({ type: "pkcs8", format: "pem" }),
  };
  const paths: string[] = [];
  let redirect = false;
  const mf = new Miniflare(
    convertV4MiniflareOptions({
      compatibilityDate: "2026-12-01",
      modules: await workerModules({ entryPoints: ["tests/local.ts"] }),
      bindings: { BI_READER: JSON.stringify(reader) },
      outboundService: (req) => {
        const url = new URL(req.url);
        paths.push(url.pathname);
        if (url.href === "https://oauth2.googleapis.com/token")
          return WorkerResponse.json({ access_token: "example" });
        assert.equal(url.host, "bigquery.googleapis.com");
        if (url.pathname.endsWith("/jobs")) {
          if (redirect)
            return WorkerResponse.redirect("https://example.org/other", 307);
          return WorkerResponse.json({ statistics: { query: checked } });
        }
        return WorkerResponse.json({
          jobComplete: true,
          totalRows: "1",
          totalBytesProcessed: "0",
          rows: [{ f: [{ v: "42" }] }],
        });
      },
    }),
  );
  try {
    const preview = () =>
      mf.dispatchFetch("https://example.org/api/bi/preview", {
        method: "POST",
        headers: {
          Origin: "https://example.org",
          "Content-Type": "application/json",
          "Cf-Access-Jwt-Assertion": "owner",
        },
        body: JSON.stringify({
          source: "bigquery",
          board: "試験",
          title: "集計",
          chart: "number",
          frequency: 0,
          sql: "SELECT 42",
        }),
      });
    const result = await preview();
    assert.equal(result.status, 200);
    const chart: unknown = await result.json();
    assert.deepEqual(chart, {
      data: [{ label: "合計", value: 42 }],
      through: null,
      bytes: 0,
    });
    redirect = true;
    assert.equal((await preview()).status, 422);
    assert.deepEqual(paths, [
      "/token",
      "/bigquery/v2/projects/demo/jobs",
      "/bigquery/v2/projects/demo/queries",
      "/token",
      "/bigquery/v2/projects/demo/jobs",
    ]);
  } finally {
    await mf.dispose();
  }
});
void test("複数系列は D1 と BigQuery の系列順を保ち全 SQL を検査する", async () => {
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const config = {
    ...cfg,
    email: "reader@example.com",
    host: "example.org",
    first: "2026-01-01",
    key: privateKey.export({ type: "pkcs8", format: "pem" }),
  };
  const queries: string[] = [];
  let tokens = 0;
  let blocked = false;
  const mf = new Miniflare(
    convertV4MiniflareOptions({
      compatibilityDate: "2026-12-01",
      modules: await workerModules({ entryPoints: ["tests/local.ts"] }),
      d1Databases: ["DB"],
      bindings: { BI_READER: JSON.stringify(config) },
      outboundService: async (req) => {
        const url = new URL(req.url);
        if (url.href === "https://oauth2.googleapis.com/token") {
          tokens++;
          return WorkerResponse.json({ access_token: "example" });
        }
        const body: unknown = await req.json();
        if (url.pathname.endsWith("/jobs")) {
          const { configuration } = z
            .object({
              configuration: z.object({
                dryRun: z.literal(true),
                query: z.object({ query: z.string() }),
              }),
            })
            .parse(body);
          queries.push(configuration.query.query);
          return WorkerResponse.json({
            statistics: {
              query: {
                statementType: blocked ? "SCRIPT" : "SELECT",
                schema: { fields: [{ type: "STRING" }, { type: "INTEGER" }] },
              },
            },
          });
        }
        const { query } = z.object({ query: z.string() }).parse(body);
        assert.equal(query, queries.at(-1));
        return WorkerResponse.json({
          jobComplete: true,
          totalRows: "1",
          totalBytesProcessed: "12",
          rows: [
            {
              f: [
                { v: "2027-01-01 10:00" },
                { v: query.includes("minute_html") ? "21" : "3" },
              ],
            },
          ],
        });
      },
    }),
  );
  try {
    const db = await mf.getD1Database("DB");
    await applyTestMigrations(db);
    const preview = () =>
      mf.dispatchFetch("https://example.org/api/bi/preview", {
        method: "POST",
        headers: {
          Origin: "https://example.org",
          "Content-Type": "application/json",
          "Cf-Access-Jwt-Assertion": "owner",
        },
        body: JSON.stringify({
          source: "series",
          title: "観測",
          board: "試験",
          chart: "line",
          interval: 60,
          frequency: 0,
          series: [
            ...comparison,
            {
              name: "開始",
              source: "d1",
              axis: "left",
              sql: "SELECT '2027-01-01T01:00:00Z',0",
            },
          ],
        }),
      });
    const response = await preview();
    const actual: unknown = await response.json();
    assert.deepEqual(actual, {
      data: { rows: [{ label: "2027-01-01 10:00", values: [null, 3, 21, 0] }] },
      through: null,
      bytes: 24,
    });
    assert.equal(tokens, 1);
    assert.equal(queries.length, 2);
    assert.ok(queries[0]?.includes("analytics_123.events_*"));
    blocked = true;
    assert.equal((await preview()).status, 422);
    assert.equal(queries.length, 3);
  } finally {
    await mf.dispose();
  }
});
