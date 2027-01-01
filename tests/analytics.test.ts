import { jstDay } from "@business-console/contracts/time";
import { compare } from "../apps/web/features/games/compare.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { hour, type Snapshot } from "@business-console/contracts/analytics";
import { decode } from "../apps/api/analytics.ts";
const day = jstDay.parse("2026-11-02");
const value = (value: string) => ({ value });
const metadata = { timeZone: "Asia/Tokyo" };
const response = {
  metadata,
  rowCount: 1,
  rows: [
    {
      dimensionValues: ["202611020003", "/demo/", "Direct"].map(value),
      metricValues: [value("2")],
    },
  ],
};
void test("GA4 の不完全な日と異なるタイムゾーンを除外する", () => {
  for (const mismatch of [
    { rowCount: 2 },
    { metadata: { ...metadata, dataLossFromOtherRow: true } },
    { metadata: { ...metadata, subjectToThresholding: true } },
    { metadata: { timeZone: "UTC" } },
  ])
    assert.throws(() => decode({ ...response, ...mismatch }, day));
  assert.deepEqual(decode({ metadata }, day), []);
});
void test("日本時間の深夜をまたぐ比較と公開後の半開区間", () => {
  const launch = Date.parse("2026-11-01T21:04:00+09:00");
  const fetched = Date.parse("2026-11-02T08:02:00+09:00");
  const data: Snapshot = {
    days: [
      {
        day,
        fetched: new Date(fetched),
        points: decode(response, day).map(([at, ...row]) => [
          new Date(at),
          ...row,
        ]),
      },
      {
        day: jstDay.parse("2026-11-01"),
        fetched: new Date(fetched),
        points: [
          [new Date(launch), "/demo", "Direct", 1],
          [new Date(launch + 3 * hour - 300000), "/demo", "Organic", 5],
        ],
      },
    ],
    error: null,
    started: null,
    running: false,
    launches: [{ path: "/demo", launched: new Date(launch) }],
  };
  assert.equal(compare(data, 3, false)[0]?.total, 7);
  assert.equal(compare(data, 3, true)[0]?.total, 8);
  data.launches[0] = { path: "/demo", launched: new Date(launch - 60000) };
  assert.equal(compare(data, 3, true)[0]?.total, 6);
  data.days.pop();
  assert.equal(compare(data, 3, true)[0]?.total, undefined);
});

void test("最新日の取得に失敗したら直前の揃った期間を使う", () => {
  const midnight = Date.parse(day + "T00:00:00+09:00");
  const data: Snapshot = {
    days: [
      {
        day,
        fetched: new Date(midnight + 8 * hour),
        points: decode(response, day).map(([at, ...row]) => [
          new Date(at),
          ...row,
        ]),
      },
      {
        day: jstDay.parse("2026-11-01"),
        fetched: new Date(midnight + 12 * hour),
        points: [],
      },
    ],
    error: day,
    started: null,
    running: false,
    launches: [],
  };
  assert.equal(
    compare(data, 3, false)[0]?.stop?.getTime(),
    midnight + 2 * hour,
  );
  assert.equal(compare(data, 3, false)[0]?.total, 2);
});

void test("前期間まで揃う最新の区間を優先し単独なら差分を空にする", () => {
  const fetched = Date.parse("2026-11-06T06:00:00+09:00");
  const data: Snapshot = {
    days: ["05", "03", "02"].map((n) => ({
      day: jstDay.parse("2026-11-" + n),
      fetched: new Date(fetched),
      points: [],
    })),
    launches: [{ path: "/demo", launched: new Date(0) }],
    started: null,
    running: false,
    error: null,
  };
  assert.equal(
    compare(data, 24, false)[0]?.stop?.getTime(),
    Date.parse("2026-11-04T00:00:00+09:00"),
  );
  data.days.splice(1);
  assert.equal(
    compare(data, 24, false)[0]?.stop?.getTime(),
    Date.parse("2026-11-06T00:00:00+09:00"),
  );
  assert.equal(compare(data, 24, false)[0]?.previous, null);
});

void test("公開日時がない場合は取得済みの全期間を日別に集計して欠測とゼロを分ける", () => {
  const fetched = Date.parse("2026-11-02T02:00:00+09:00");
  const data: Snapshot = {
    days: [
      {
        day,
        fetched: new Date(fetched),
        points: decode(response, day).map(([at, ...row]) => [
          new Date(at),
          ...row,
        ]),
      },
      {
        day: jstDay.parse("2026-11-01"),
        fetched: new Date(fetched),
        points: [],
      },
      {
        day: jstDay.parse("2026-10-30"),
        fetched: new Date(fetched),
        points: [[new Date(fetched - 72 * hour), "/demo", "Direct", 4]],
      },
    ],
    launches: [],
    error: null,
    started: null,
    running: false,
  };
  const game = compare(data, 3, true)[0];
  assert.deepEqual(game?.bins, [4, null, 0, 2]);
  assert.equal(game?.total, 6);
  assert.deepEqual(game?.sources, [["Direct", 6]]);
  assert.equal(game?.previous, null);
  assert.deepEqual(compare(data, 24, true)[0], game);
  assert.deepEqual(
    compare({ ...data, days: data.days.slice(0, 1) }, 3, true)[0]?.bins,
    [2],
  );
});

void test("反映済みの正時まで比較を進め、途中の時間と未報告の時間を合計に入れない", () => {
  const midnight = Date.parse(day + "T00:00:00+09:00");
  const fetched = midnight + 11 * hour + 180000;
  const data: Snapshot = {
    days: [
      {
        day,
        fetched: new Date(fetched),
        points: [
          [new Date(midnight + hour), "/demo", "Direct", 1],
          [new Date(midnight + 4 * hour), "/demo", "Direct", 8],
          [new Date(midnight + 5 * hour), "/demo", "Search", 5],
          [new Date(midnight + 6 * hour), "/demo", "Search", 3],
          [new Date(midnight + 7 * hour), "/demo", "Search", 12],
          [new Date(midnight + 7 * hour + 39 * 60000), "/other", "Search", 7],
        ],
      },
    ],
    launches: [],
    error: null,
    running: false,
    started: null,
  };
  const [game, other] = compare(data, 3, false);
  assert.equal(game?.stop?.getTime(), midnight + 7 * hour);
  assert.equal(game?.total, 16);
  assert.equal(game?.previous, 1);
  assert.deepEqual(game?.bins, [8, 5, 3, 12, null, null, null]);
  assert.deepEqual(game?.sources, [
    ["Direct", 8],
    ["Search", 8],
  ]);
  assert.equal(game?.provisionalFrom?.getTime(), midnight + 5 * hour);
  assert.equal(other?.stop?.getTime(), game?.stop?.getTime());
  assert.deepEqual(other?.bins, [0, null, null, 7, null, null, null]);
  const today = data.days[0];
  assert(today);
  today.fetched = new Date(today.fetched.getTime() + hour);
  today.points.push([new Date(midnight + 8 * hour), "/demo", "Direct", 2]);
  const next = compare(data, 3, false)[0];
  assert.equal(next?.stop?.getTime(), midnight + 8 * hour);
  assert.equal(next?.total, 20);
  assert.deepEqual(next?.bins, [5, 3, 12, 2, null, null, null]);
});
