import assert from "node:assert/strict";
import { test } from "node:test";
import { generateKeyPairSync } from "node:crypto";
import { readRealtimeStarts } from "../apps/api/realtimeStarts.ts";
import { realtimeStarts } from "@business-console/contracts/analytics";
import app from "./local.ts";
const totals = [{ metricValues: [{ value: "8" }] }];
const row = (minute: string, n: string) => ({
  dimensionValues: [{ value: minute }],
  metricValues: [{ value: n }],
});
const rows = [row("00", "2"), row("29", "6")];
void test("開始速報を古い分から並べ、欠落した集計を拒否する", () => {
  const result = readRealtimeStarts(
    { rows, rowCount: 2, totals },
    new Date(100),
  );
  assert.equal(result.counts.length, 30);
  assert.equal(result.counts[0], 6);
  assert.equal(result.counts[1], 0);
  assert.equal(result.counts.at(-1), 2);
  assert.throws(() =>
    readRealtimeStarts({ rows, rowCount: 3, totals }, new Date(100)),
  );
  assert.throws(() =>
    readRealtimeStarts({ rows: [rows[0]], rowCount: 1, totals }, new Date(100)),
  );
  assert.throws(() =>
    readRealtimeStarts(
      { rows: [row("30", "8")], rowCount: 1, totals },
      new Date(100),
    ),
  );
  assert.deepEqual(
    readRealtimeStarts(
      { totals: [{ metricValues: [{ value: "0" }] }] },
      new Date(100),
    ).counts,
    Array(30).fill(0),
  );
});
void test("直近 30 分に該当イベントがないときだけ GA4 の空の合計行を受け入れる", () => {
  const empty = { totals: [{}] };
  assert.deepEqual(
    readRealtimeStarts(empty, new Date(100)).counts,
    Array(30).fill(0),
  );
  assert.throws(() =>
    readRealtimeStarts({ ...empty, rowCount: 1 }, new Date(100)),
  );
  assert.throws(() =>
    readRealtimeStarts(
      { ...empty, rowCount: 1, rows: [row("00", "0")] },
      new Date(100),
    ),
  );
  assert.throws(() => readRealtimeStarts({}, new Date(100)));
});
void test("本人の同一オリジンから直近 30 分の開始回数だけを取得する", async (t) => {
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const ANALYTICS = JSON.stringify({
    property: "123",
    host: "demo.example.org",
    email: "viewer@example.org",
    key: privateKey.export({ type: "pkcs8", format: "pem" }),
  });
  const requests: unknown[] = [];
  t.mock.method(
    globalThis,
    "fetch",
    async (url: string, options: RequestInit) => {
      if (url === "https://oauth2.googleapis.com/token")
        return Response.json({ access_token: "test" });
      assert.equal(
        url,
        "https://analyticsdata.googleapis.com/v1beta/properties/123:runRealtimeReport",
      );
      const body: unknown = await new Request(url, options).json();
      requests.push(body);
      return Response.json({ rows, rowCount: 2, totals });
    },
  );
  const query = (role: string, origin: string) =>
    app.request(
      "http://localhost/api/analytics/realtime",
      {
        method: "POST",
        headers: {
          Origin: origin,
          "Content-Type": "application/json",
          "Cf-Access-Jwt-Assertion": role,
        },
        body: "{}",
      },
      { ANALYTICS },
    );
  assert.equal((await query("agent", "http://localhost")).status, 403);
  assert.equal((await query("owner", "https://example.org")).status, 403);
  assert.equal(requests.length, 0);
  const res = await query("owner", "http://localhost");
  assert.equal(res.status, 200);
  const json: unknown = await res.json();
  assert.equal(realtimeStarts.parse(json).counts[0], 6);
  assert.partialDeepStrictEqual(requests[0], {
    dimensions: [{ name: "minutesAgo" }],
    metrics: [{ name: "eventCount" }],
    minuteRanges: [{ startMinutesAgo: 29, endMinutesAgo: 0 }],
    dimensionFilter: {
      filter: {
        fieldName: "eventName",
        stringFilter: { value: "level_start" },
      },
    },
  });
});
