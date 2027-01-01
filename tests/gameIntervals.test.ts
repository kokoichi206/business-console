import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { applyTestMigrations } from "../packages/db/testDatabase.ts";
import { storeSample } from "@business-console/db";
import {
  minuteIndex,
  summarizePages,
  titlePaths,
} from "../apps/api/livePages.ts";
import { generateKeyPairSync } from "node:crypto";
import app from "./local.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  gameIntervalReport,
  gameIntervalRequest,
} from "@business-console/contracts/site-events";
import { hour } from "@business-console/contracts/analytics";
import { minuteRange } from "../apps/api/gameIntervals.ts";

void test("区間の終端を含めず日本時間の午前 0 時で集計日を切り替える", () => {
  const midnight = Date.parse("2026-12-31T00:00:00+09:00");
  const previous = minuteRange(
    new Date(midnight - hour / 2),
    new Date(midnight),
  );
  const recent = minuteRange(new Date(midnight), new Date(midnight + hour / 2));
  assert.deepEqual(previous.dateRanges, [
    { startDate: "2026-12-30", endDate: "2026-12-30" },
  ]);
  assert.deepEqual(recent.dateRanges, [
    { startDate: "2026-12-31", endDate: "2026-12-31" },
  ]);
  const slots = previous.filter.inListFilter.values;
  assert.equal(slots.length, 30);
  assert.equal(slots[0], "202612302330");
  assert.equal(slots.at(-1), "202612302359");
  assert.equal(recent.filter.inListFilter.values[0], "202612310000");
  const wholeHour = minuteRange(new Date(midnight - hour), new Date(midnight));
  assert.equal(new Set(wholeHour.filter.inListFilter.values).size, 60);
  assert.deepEqual(wholeHour.filter.inListFilter.values.slice(30), slots);
});

void test("30 分と 1 時間の境界以外を時間比較の終了時刻に指定できない", () => {
  const end = Date.parse("2026-12-30T10:30:00+09:00");
  assert(
    gameIntervalRequest.safeParse({
      minutes: "30",
      end: new Date(end).toISOString(),
    }).success,
  );
  assert(
    !gameIntervalRequest.safeParse({
      minutes: "60",
      end: new Date(end).toISOString(),
    }).success,
  );
  assert(
    !gameIntervalRequest.safeParse({
      minutes: "30",
      end: new Date(end - 1).toISOString(),
    }).success,
  );
  assert(!gameIntervalRequest.safeParse({ minutes: "15" }).success);
});

void test("GA4 の最新イベントがある区間を除きパスとイベントごとに両期間の人数を直接取得する", async (t) => {
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const ANALYTICS = JSON.stringify({
    property: "123",
    host: "demo.example.org",
    email: "viewer@example.org",
    key: privateKey.export({ type: "pkcs8", format: "pem" }),
  });
  const end = Date.parse("2026-12-30T14:30:00+09:00");
  const reports: unknown[] = [];
  const metadata = { timeZone: "Asia/Tokyo" };
  t.mock.method(
    globalThis,
    "fetch",
    async (url: string, options: RequestInit) => {
      if (url === "https://oauth2.googleapis.com/token")
        return Response.json({ access_token: "test" });
      assert.equal(
        url,
        "https://analyticsdata.googleapis.com/v1beta/properties/123:runReport",
      );
      const report: unknown = await new Request(url, options).json();
      reports.push(report);
      if (reports.length === 1)
        return Response.json({
          metadata,
          rows: [{ dimensionValues: [{ value: "202612301437" }] }],
        });
      return Response.json({
        metadata,
        rowCount: 1,
        rows: [
          {
            dimensionValues: [{ value: "/demo/" }, { value: "share" }],
            metricValues: [
              { value: reports.length === 2 ? "16" : "12" },
              { value: "5" },
            ],
          },
        ],
      });
    },
  );
  const response = await app.request(
    "http://localhost/api/pages/games",
    {
      method: "POST",
      headers: {
        Origin: "http://localhost",
        "Content-Type": "application/json",
        "Cf-Access-Jwt-Assertion": "owner",
      },
      body: JSON.stringify({ minutes: "30" }),
    },
    { ANALYTICS },
  );
  assert.equal(response.status, 200);
  const json: unknown = await response.json();
  assert.equal(reports.length, 3);
  assert.partialDeepStrictEqual(reports[0], {
    orderBys: [{ dimension: { dimensionName: "dateHourMinute" }, desc: true }],
  });
  for (const [index, stop] of [end, end - hour / 2].entries()) {
    const { dateRanges, filter } = minuteRange(
      new Date(stop - hour / 2),
      new Date(stop),
    );
    assert.partialDeepStrictEqual(reports[index + 1], {
      dateRanges,
      dimensionFilter: {
        andGroup: {
          expressions: [
            {
              filter: {
                fieldName: "hostName",
                stringFilter: { value: "demo.example.org" },
              },
            },
            { filter },
          ],
        },
      },
      dimensions: [{ name: "pagePath" }, { name: "eventName" }],
      metrics: [{ name: "eventCount" }, { name: "totalUsers" }],
    });
  }
  assert.deepEqual(json, {
    latest: new Date("2026-12-30T14:37:00+09:00").toISOString(),
    end: new Date(end).toISOString(),
    rows: [
      ["/demo/", "share", 16, 5, "recent"],
      ["/demo/", "share", 12, 5, "previous"],
    ],
  });
});

void test("日別は日本時間の午前 0 時を終端にして昨日と一昨日を直接比較する", async (t) => {
  const end = Date.parse("2026-01-01T00:00:00+09:00");
  assert(
    gameIntervalRequest.safeParse({
      minutes: "1440",
      end: new Date(end).toISOString(),
    }).success,
  );
  assert(
    !gameIntervalRequest.safeParse({
      minutes: "1440",
      end: new Date(end + 9 * hour).toISOString(),
    }).success,
  );
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const ANALYTICS = JSON.stringify({
    property: "123",
    host: "example.org",
    email: "viewer@example.org",
    key: privateKey.export({ type: "pkcs8", format: "pem" }),
  });
  const reports: unknown[] = [];
  t.mock.method(
    globalThis,
    "fetch",
    async (url: string, options: RequestInit) => {
      if (url === "https://oauth2.googleapis.com/token")
        return Response.json({ access_token: "test" });
      const report: unknown = await new Request(url, options).json();
      reports.push(report);
      return Response.json({ metadata: { timeZone: "Asia/Tokyo" } });
    },
  );
  const now = end + hour;
  t.mock.timers.enable({ apis: ["Date"], now });
  const response = await app.request(
    "http://localhost/api/pages/games",
    {
      method: "POST",
      headers: {
        Origin: "http://localhost",
        "Content-Type": "application/json",
        "Cf-Access-Jwt-Assertion": "owner",
      },
      body: JSON.stringify({ minutes: "1440" }),
    },
    { ANALYTICS },
  );
  assert.equal(response.status, 200);
  const json: unknown = await response.json();
  assert.partialDeepStrictEqual(json, {
    end: new Date(end).toISOString(),
    rows: [],
  });
  assert.equal(reports.length, 2);
  for (const [i, date] of ["2025-12-31", "2025-12-30"].entries()) {
    assert.partialDeepStrictEqual(reports[i], {
      dateRanges: [{ startDate: date, endDate: date }],
      dimensionFilter: { filter: { fieldName: "hostName" } },
      metrics: [{ name: "eventCount" }, { name: "totalUsers" }],
    });
  }
});

void test("重複する分は置き換え、複数のパスや他ホストに対応するタイトルを除く", () => {
  const paths = titlePaths(
    [
      ["demo", "/a", "A"],
      ["demo", "/b", "B"],
      ["demo", "/c", "B"],
      ["demo", "/b", "B"],
      ["demo", "/x", "C"],
      ["another", "/x", "C"],
    ],
    "demo",
  );
  const index = minuteIndex([
    { observed: new Date(120000), bins: [[["A", 5, 3]], [["A", 2, 1]]] },
    {
      observed: new Date(180000),
      bins: [
        [
          ["A", 6, 2],
          ["B", 4, 4],
        ],
        [["C", 3, 1]],
      ],
    },
  ]);
  assert.deepEqual(
    summarizePages(index, paths, new Date(0), new Date(240000)),
    {
      covered: 3,
      omitted: true,
      pages: [{ path: "/a", views: 11, peak: 3 }],
    },
  );
  assert.deepEqual(summarizePages(index, paths, new Date(0), new Date(60000)), {
    covered: 1,
    omitted: false,
    pages: [{ path: "/a", views: 5, peak: 3 }],
  });
});

void test("正時までの速報を先に開き途中経過と通常集計へ切り替える", async (t) => {
  const runtime = new Miniflare(
    convertV4MiniflareOptions({
      modules: true,
      script: "export default {}",
      d1Databases: ["DB"],
    }),
  );
  t.after(() => runtime.dispose());
  const DB = await runtime.getD1Database("DB");
  await applyTestMigrations(DB);
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const ANALYTICS = JSON.stringify({
    property: "123",
    host: "demo.example.org",
    email: "viewer@example.org",
    key: privateKey.export({ type: "pkcs8", format: "pem" }),
  });
  const start = Date.parse("2026-12-31T00:00:00+09:00");
  t.mock.timers.enable({ apis: ["Date"], now: start + 11 * 60000 });
  const scope = "game-minutes:123@demo.example.org";
  for (const offset of [-91, -65, -39, -13, 0]) {
    await storeSample(
      DB,
      {
        scope,
        kind: "live",
        observed: new Date(start + offset * 60000),
        payload: JSON.stringify(
          Array.from({ length: 29 }, () => [["Forest", 2, 2]]),
        ),
      },
      new Date(0),
    );
  }
  let stamp = "202612302003";
  const metadata = { timeZone: "Asia/Tokyo" };
  const cell = (value: string) => ({ value });
  const row = (dims: string[], n: number) => ({
    dimensionValues: dims.map(cell),
    metricValues: [cell(String(n)), cell("1")],
  });
  t.mock.method(
    globalThis,
    "fetch",
    async (url: string, options: RequestInit) => {
      if (url === "https://oauth2.googleapis.com/token")
        return Response.json({ access_token: "test" });
      const body = await new Request(url, options).text();
      if (body.includes("orderBys"))
        return Response.json({
          metadata,
          rows: [{ dimensionValues: [cell(stamp)] }],
        });
      if (url.endsWith("runRealtimeReport")) {
        return Response.json({
          rowCount: 29,
          rows: Array.from({ length: 29 }, (_, i) =>
            row([String(i + 1).padStart(2, "0"), "Forest"], 3),
          ),
        });
      }
      if (body.includes("pageTitle"))
        return Response.json({
          metadata,
          rowCount: 1,
          rows: [row(["demo.example.org", "/forest/", "Forest"], 1)],
        });
      return Response.json({
        metadata,
        rowCount: 1,
        rows: [row(["/forest/", "level_start"], 12)],
      });
    },
  );
  async function read(minutes: string, provisional: boolean, current = false) {
    const res = await app.request(
      "http://localhost/api/pages/games",
      {
        method: "POST",
        headers: {
          Origin: "http://localhost",
          "Content-Type": "application/json",
          "Cf-Access-Jwt-Assertion": "owner",
        },
        body: JSON.stringify({ minutes, provisional, current }),
      },
      { ANALYTICS, DB },
    );
    assert.equal(res.status, 200);
    const json: unknown = await res.json();
    return gameIntervalReport.parse(json);
  }
  for (const minutes of ["30", "60"]) {
    const result = await read(minutes, true);
    assert.equal(result.end.getTime(), start);
    assert.equal(result.canOpenCurrent, true);
    assert.deepEqual(result.rows, []);
    assert.equal(result.live?.recent.covered, Number(minutes));
    assert.equal(result.live?.recent.pages[0]?.views, Number(minutes) * 2 + 18);
    assert.equal(result.live?.previous?.pages[0]?.views, Number(minutes) * 2);
    const current = await read(minutes, true, true);
    assert.equal(current.observedMinutes, 11);
    assert.equal(current.live?.recent.pages[0]?.views, 33);
    assert.equal(current.live?.previous?.pages[0]?.views, 22);
    const off = await read(minutes, false);
    assert.equal(off.end.getTime(), start - 4 * hour);
    assert.equal(off.live, undefined);
  }
  stamp = "202612302358";
  const mixed = await read("60", true);
  assert(mixed.live?.recent);
  assert.equal(mixed.live.previous, undefined);
  assert.deepEqual(mixed.rows, [
    ["/forest/", "level_start", 12, 1, "previous"],
  ]);
  stamp = "202612310003";
  const normal = await read("60", true);
  assert.equal(normal.live, undefined);
  assert.equal(normal.rows.length, 2);
  assert.equal(normal.rows[0]?.[2], 12);
});
