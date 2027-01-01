import { jstDay } from "@business-console/contracts/time";
import { gameHistory, siteByScope, readAudience } from "@business-console/db";
import { applyTestMigrations } from "@business-console/db/testing";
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
    sites: {
      blog: { property: "456", host: "blog.example.com" },
      shop: { property: "789", host: "shop.example.com" },
    },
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
        const requestBody: unknown = await req.clone().json();
        if (JSON.stringify(requestBody).includes("activeUsers")) {
          const q = z
            .object({
              dimensions: z.array(z.object({ name: z.string() })),
              dimensionFilter: z.object({
                andGroup: z.object({
                  expressions: z.array(
                    z.object({
                      filter: z.object({
                        fieldName: z.string(),
                        inListFilter: z
                          .object({ values: z.array(z.string()) })
                          .optional(),
                      }),
                    }),
                  ),
                }),
              }),
            })
            .parse(requestBody);
          const dims = q.dimensions.map((d) => d.name).join();
          const filters = q.dimensionFilter.andGroup.expressions.map(
            (e) => e.filter,
          );
          const dates = filters.find((f) => f.fieldName === "date")
            ?.inListFilter?.values;
          if (dims === "pagePath") {
            assert.deepEqual(dates, ["20261201", "20261208"]);
            assert.match(JSON.stringify(requestBody), /level_start/);
          }
          const cells =
            dims === "date"
              ? [["20261201"], ["20261208"]]
              : dims === "date,pagePath"
                ? [
                    ["20261201", "/a"],
                    ["20261208", "/a"],
                    ["20261208", ""],
                    ["20261208", "(not set)"],
                  ]
                : dims === "pagePath"
                  ? [["/a"], [""], ["(not set)"]]
                  : [
                      ["20261208", "returning"],
                      ["20261208", ""],
                      ["20261208", "(not set)"],
                    ];
          return Response.json({
            metadata: { timeZone: "Asia/Tokyo", subjectToThresholding: bad },
            rowCount: cells.length,
            rows: cells.map((row) => ({
              dimensionValues: row.map((value) => ({ value })),
              metricValues: [
                { value: "5" },
                { value: dims === "pagePath" ? "14" : "10" },
              ],
            })),
          });
        }
        if (
          z
            .object({ metrics: z.array(z.unknown()).length(2) })
            .safeParse(requestBody).success
        ) {
          return Response.json({
            metadata: { timeZone: "Asia/Tokyo" },
            rowCount: 1,
            rows: [
              {
                dimensionValues: (JSON.stringify(requestBody).includes(
                  "itemName",
                )
                  ? ["book"]
                  : ["/demo", "page_view"]
                ).map((value) => ({ value })),
                metricValues: [{ value: "24" }, { value: "12" }],
              },
            ],
          });
        }
        if (
          req.url.endsWith("/456:runReport") ||
          req.url.endsWith("/789:runReport")
        ) {
          const blog = req.url.endsWith("/456:runReport");
          if (denied && blog) return new Response("", { status: 403 });
          const body: unknown = await req.json();
          const q = z
            .object({
              dateRanges: z.tuple([z.object({ endDate: z.string() })]),
              dimensionFilter: z.object({
                filter: z.object({
                  stringFilter: z.object({ value: z.string() }),
                }),
              }),
            })
            .parse(body);
          assert.equal(
            q.dimensionFilter.filter.stringFilter.value,
            blog ? "blog.example.com" : "shop.example.com",
          );
          return Response.json({
            metadata: { timeZone: "Asia/Tokyo" },
            rowCount: 1,
            rows: [
              {
                dimensionValues: [
                  { value: q.dateRanges[0].endDate.replaceAll("-", "") },
                  { value: "page_view" },
                ],
                metricValues: [{ value: denied ? "5" : "2" }],
              },
            ],
          });
        }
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
    await applyTestMigrations(db);
    const worker = await mf.getWorker();
    const scope = config.property + "@" + config.host;
    const hourly = () => worker.scheduled({ cron: "55 * * * *" });
    assert.equal((await hourly()).outcome, "exception");
    assert.deepEqual(await readAudience(db, scope), []);
    bad = false;
    assert.equal((await hourly()).outcome, "ok");
    const audience = await readAudience(db, scope);
    assert.equal(audience.length, 2);
    assert.deepEqual(audience[1]?.payload.games, [
      {
        path: "/a",
        active: 5,
        total: 10,
        unionYesterday: null,
        unionWeekAgo: 14,
      },
    ]);
    assert.equal(audience[1]?.payload.returning?.active, 5);
    assert.equal(audience[0]?.payload.returning, null);
    bad = true;
    assert.equal((await hourly()).outcome, "exception");
    assert.deepEqual(await readAudience(db, scope), audience);
    const run = async () => {
      calls = 0;
      const task = worker.scheduled({ cron: "17 * * * *" });
      assert.equal((await task).outcome, bad || denied ? "exception" : "ok");
      const { history, last } = await gameHistory(
        db,
        config.property + "@" + config.host,
        jstDay.parse("1970-01-01"),
      );
      assert(last?.finished);
      return {
        n: history.filter((row) => row.payload.length === 2).length,
        error: last.error,
      };
    };
    assert.equal((await run()).n, 8);
    const pages = await siteByScope(db, "pages:games:123@example.com");
    assert.deepEqual(pages?.payload, [
      ["/demo", "page_view", 24, 12, "recent"],
      ["/demo", "page_view", 24, 12, "previous"],
    ]);
    bad = false;
    for (let i = 0; i < 5; i++) assert.equal((await run()).error, null);
    assert.equal((await run()).n, 28);
    denied = true;
    assert.deepEqual(await run(), { n: 28, error: "Google HTTP 403" });
    const sites = await Promise.all(
      Object.entries(config.sites).map(async ([id, site]) => {
        const row = await siteByScope(
          db,
          id + ":" + site.property + "@" + site.host,
        );
        assert(row);
        return {
          ok: row.attempted.getTime() === row.fetched?.getTime(),
          events: row.payload?.[0]?.[2],
        };
      }),
    );
    assert.deepEqual(sites, [
      { ok: false, events: 2 },
      { ok: true, events: 5 },
    ]);
  } finally {
    await mf.dispose();
  }
});
