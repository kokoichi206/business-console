import { test } from "node:test";
import assert from "node:assert/strict";
import {
  definition,
  sameQuery,
  type SeriesDefinition,
} from "@business-console/contracts/bi";
import { alignSeries } from "../apps/api/timeline.ts";
import { comparison } from "../apps/web/features/bi/examples.ts";
const d: SeriesDefinition = {
  source: "series",
  title: "比較",
  board: "試験",
  frequency: 0,
  chart: "line",
  interval: 60,
  series: comparison,
};
void test("日本時間の同じ時間帯を揃え、欠測、負数、実測の 0 を保つ", () => {
  const input = definition.parse(d);
  assert.equal(input.source, "series");
  assert.deepEqual(
    alignSeries(d, [
      [
        { label: "2027-01-02 01:00", value: 0 },
        { label: "2027-01-01 23:00", value: -1 },
      ],
      [{ label: "2027-01-01T14:00:00Z", value: 3 }],
      [{ label: "2027-01-02T01:00:00+09:00", value: 4 }],
    ]).rows,
    [
      { label: "2027-01-01 23:00", values: [-1, 3, null] },
      { label: "2027-01-02 00:00", values: [null, null, null] },
      { label: "2027-01-02 01:00", values: [0, null, 4] },
    ],
  );
  assert.deepEqual(
    alignSeries({ ...d, interval: 1440 }, [
      [{ label: "2027-01-02", value: 1 }],
      [],
      [],
    ]).rows,
    [{ label: "2027-01-02", values: [1, null, null] }],
  );
});
void test("日時が重複、間隔と不一致、時系列が長すぎる場合は拒否する", () => {
  for (const labels of [
    ["2027-01-02 00:00", "2027-01-01T15:00:00Z"],
    ["2027-01-01 00:30"],
    ["2027-01-01", "2027-01-31"],
    ["合計"],
  ]) {
    assert.throws(
      () =>
        alignSeries(d, [labels.map((label) => ({ label, value: 1 })), [], []]),
      /X 表示増分|720/,
    );
  }
});
void test("系列の名前、縦軸、タブの変更では再集計しない", () => {
  assert.ok(
    sameQuery(d, {
      ...d,
      board: "別",
      series: d.series.map((s) => ({
        ...s,
        axis: "right",
        name: s.name + "日別",
      })),
    }),
  );
  assert.ok(!sameQuery(d, { ...d, interval: 30 }));
  assert.ok(!sameQuery(d, { ...d, series: d.series.slice().reverse() }));
  assert.ok(
    !sameQuery(d, {
      ...d,
      series: d.series.map((s) => ({ ...s, sql: "SELECT 1" })),
    }),
  );
});
