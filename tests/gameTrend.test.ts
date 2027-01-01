import { generateKeyPairSync } from "node:crypto";
import assert from "node:assert/strict";
import { test } from "node:test";
import { z } from "zod";
import { day, hour } from "@business-console/contracts/analytics";
import {
  gameTrendHistory,
  type GameTrendRequest,
} from "@business-console/contracts/site-events";
import app from "./local.ts";

const end = Date.parse("2026-01-02T00:00:00+09:00");
const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const ANALYTICS = JSON.stringify({
  property: "123",
  host: "demo.example.org",
  email: "viewer@example.org",
  key: privateKey.export({ type: "pkcs8", format: "pem" }),
});
const request = (
  input: GameTrendRequest,
  role = "owner",
  origin = "http://localhost",
) =>
  app.request(
    "http://localhost/api/pages/games/trend",
    {
      method: "POST",
      headers: {
        Origin: origin,
        "Content-Type": "application/json",
        "Cf-Access-Jwt-Assertion": role,
      },
      body: JSON.stringify(input),
    },
    { ANALYTICS },
  );
const trend = { interval: "30", end: new Date(end), event: "share" } as const;
void test("本人の同一オリジンで有効な終了時刻だけを受け付ける", async () => {
  assert.equal((await request(trend, "agent")).status, 403);
  assert.equal(
    (await request(trend, "owner", "https://example.org")).status,
    403,
  );
  for (const stop of [end + 1, Math.ceil(Date.now() / day) * day + day]) {
    assert.equal(
      (await request({ ...trend, end: new Date(stop) })).status,
      400,
    );
  }
  assert.equal(
    (await request({ ...trend, interval: "week", end: new Date(end + hour) }))
      .status,
    400,
  );
});
const reportRow = (dims: string[], count: number) => ({
  dimensionValues: dims.map((value) => ({ value })),
  metricValues: [{ value: String(count) }, { value: count ? "1" : "0" }],
});
const metadata = { timeZone: "Asia/Tokyo" };
void test("日をまたぐ前半と後半の分を分けて欠測と実測のゼロを保つ", async (t) => {
  const filters: string[][] = [];
  t.mock.method(
    globalThis,
    "fetch",
    async (url: string, options: RequestInit) => {
      if (url === "https://oauth2.googleapis.com/token")
        return Response.json({ access_token: "test" });
      const raw: unknown = await new Request(url, options).json();
      const filter = z.object({
        filter: z.object({
          fieldName: z.literal("dateHourMinute"),
          inListFilter: z.object({ values: z.array(z.string()) }),
        }),
      });
      const report = z
        .object({
          dimensionFilter: z.object({
            andGroup: z.object({
              expressions: z.tuple([z.unknown(), z.unknown(), filter]),
            }),
          }),
        })
        .parse(raw);
      const [host, event, minutes] =
        report.dimensionFilter.andGroup.expressions;
      assert.partialDeepStrictEqual(host, {
        filter: {
          fieldName: "hostName",
          stringFilter: { value: "demo.example.org" },
        },
      });
      assert.partialDeepStrictEqual(event, {
        filter: { fieldName: "eventName", stringFilter: { value: "share" } },
      });
      const slots = minutes.filter.inListFilter.values;
      filters.push(slots);
      const count = slots[0]?.endsWith("30") ? 4 : 0;
      return Response.json({
        metadata,
        rowCount: 1,
        rows: [reportRow(["/a", "2026010123"], count)],
      });
    },
  );
  const response = await request({
    ...trend,
    end: new Date(end + hour + hour / 2),
  });
  const json: unknown = await response.json();
  const bins = gameTrendHistory.parse(json);
  assert.equal(filters.length, 2);
  assert.equal(new Set(filters.flat()).size, 660);
  assert.equal(filters.flat().sort().at(-1), "202601020029");
  filters.length = 0;
  const partial = await request({
    ...trend,
    end: new Date(end + hour + hour / 2),
    observedMinutes: 8,
  });
  assert.equal(partial.status, 200);
  assert.equal(new Set(filters.flat()).size, 22 * 8);
  assert.equal(filters.flat().sort().at(-1), "202601020007");
  assert.equal((await request({ ...trend, observedMinutes: 31 })).status, 400);
  assert.equal(
    (await request({ ...trend, interval: "1440", observedMinutes: 8 })).status,
    400,
  );
  assert.equal(bins.length, 22);
  assert.deepEqual(bins.slice(-4), [[], [["/a", 0, 0]], [["/a", 4, 1]], []]);
});
void test("週ごとに 7 日ずつ取得し表の直近 2 週と重複させない", async (t) => {
  const ranges: string[] = [];
  t.mock.method(
    globalThis,
    "fetch",
    async (url: string, options: RequestInit) => {
      if (url === "https://oauth2.googleapis.com/token")
        return Response.json({ access_token: "test" });
      const raw: unknown = await new Request(url, options).json();
      const {
        dateRanges: [range],
      } = z
        .object({
          dateRanges: z.tuple([
            z.object({ startDate: z.string(), endDate: z.string() }),
          ]),
        })
        .parse(raw);
      assert.equal(
        Date.parse(range.endDate) - Date.parse(range.startDate),
        6 * day,
      );
      ranges.push(range.endDate);
      return Response.json({
        metadata,
        rowCount: 1,
        rows: [reportRow(["/b"], 5)],
      });
    },
  );
  const response = await request({ ...trend, interval: "week" });
  const json: unknown = await response.json();
  const bins = gameTrendHistory.parse(json);
  assert.equal(bins.length, 6);
  assert.equal(new Set(ranges).size, 6);
  assert.equal(ranges.sort().at(-1), "2025-12-18");
  assert.deepEqual(bins[0], [["/b", 5, 1]]);
});
