import { jstDay } from "@business-console/contracts/time";
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  strawberry,
  percentStats,
  distribution,
  realtimeSummary,
  boothSummary,
} from "../apps/api/monitor.ts";
const v = (value: string) => ({ value });
const metadata = { timeZone: "Asia/Tokyo" };
void test("いちご率の分母に頭・しっぽ・未設定を含めない", () => {
  assert.deepEqual(
    strawberry(
      new Map([
        ["いちご", 3],
        ["なし", 9],
        ["頭", 7],
        ["しっぽ", 13],
        ["", 4],
      ]),
    ),
    { strawberry: 3, none: 9, denominator: 12, percent: 25 },
  );
  assert.equal(strawberry(new Map()).percent, null);
  assert.throws(() => distribution({ metadata, rowCount: 1, rows: [] }));
});
void test("回答件数で重み付けした割合の中央値と平均を求める", () => {
  assert.deepEqual(
    percentStats(
      new Map([
        ["10%", 3],
        ["0%", 1],
        ["", 99],
      ]),
    ),
    { size: 4, median: 10, weightedSum: 30, mean: 7.5 },
  );
  assert.equal(
    percentStats(
      new Map([
        ["10%", 2],
        ["20%", 2],
      ]),
    )?.median,
    15,
  );
  assert.throws(() => percentStats(new Map([["101%", 1]])));
});
void test("タイトルを合算せず全体のアクティブユーザーを使う", () => {
  const total = (range: string) => ({
    dimensionValues: [v("RESERVED_TOTAL"), v(range)],
    metricValues: [v(range === "long" ? "5" : "2"), v("7")],
  });
  const rows = ["one", "(other)"].map((title) => ({
    dimensionValues: [v(title), v("long")],
    metricValues: [v("3"), v("4")],
  }));
  const raw = {
    rowCount: 2,
    totals: [total("short"), total("long")],
    rows: [
      ...rows,
      ...["one", "(other)"].map((title) => ({
        dimensionValues: [v(title), v("short")],
        metricValues: [v("1"), v("1")],
      })),
    ],
  };
  const r = realtimeSummary(raw);
  assert.equal(r.summary.all.activeUsers, 5);
  assert.equal(r.summary.byTitle[1]?.title, "(other)");
  assert.equal(r.short.one, 1);
  assert.throws(() => realtimeSummary({ ...raw, rows: raw.rows.slice(1) }));
  assert.deepEqual(
    realtimeSummary({ rowCount: 2, totals: [total("long"), {}], rows }).short,
    {},
  );
  assert.equal(
    realtimeSummary({ totals: [{}, {}] }).summary.all.activeUsers,
    0,
  );
});
void test("店舗と商品を限定して言語別の表示をまとめ URL の他の値を渡さない", () => {
  const rows = [
    "/items/1?via=nodo-trial&x=private",
    "/ja/items/2",
    "/en/items/3",
  ].map((path) => ({
    dimensionValues: ["2026123001", "booth.pm", path, "direct"].map(v),
    metricValues: [v("2")],
  }));
  const result = boothSummary(
    { rows, rowCount: 3, metadata },
    {
      property: "123",
      host: "demo.booth.pm",
      free: "2",
      paid: "1",
      start: jstDay.parse("2026-12-20"),
    },
    jstDay.parse("2026-12-30"),
  );
  assert.deepEqual(
    result.views.map((r) => [r.item, r.via]),
    [
      ["paid", "nodo-trial"],
      ["free", null],
    ],
  );
  assert(!JSON.stringify(result).includes("private"));
});
