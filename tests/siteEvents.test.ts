import assert from "node:assert/strict";
import { test } from "node:test";
import { jstDay } from "@business-console/contracts/time";
import { parseEvents } from "../apps/api/siteEvents.ts";
void test("サイトの集計では期間外の行と欠落のある応答を拒否する", () => {
  const date = jstDay.parse("2026-12-29");
  const next = jstDay.parse("2026-12-30");
  const metadata = { timeZone: "Asia/Tokyo" };
  const report = {
    metadata,
    rowCount: 1,
    rows: [
      {
        dimensionValues: [{ value: "20261229" }, { value: "select_item" }],
        metricValues: [{ value: "3" }],
      },
    ],
  };
  assert.deepEqual(parseEvents(report, date, date), [[date, "select_item", 3]]);
  assert.throws(() => parseEvents(report, next, next));
  assert.throws(() => parseEvents({ ...report, rowCount: 2 }, date, date));
  assert.throws(() =>
    parseEvents(
      { ...report, metadata: { ...metadata, subjectToThresholding: true } },
      date,
      date,
    ),
  );
});

import { parsePages } from "../apps/api/pages.ts";
void test("ページ別の回数と期間内ユーザー数を区別し、集約や欠落のある応答を拒否する", () => {
  const result = {
    metadata: { timeZone: "Asia/Tokyo" },
    rowCount: 1,
    rows: [
      {
        dimensionValues: ["/post", "click"].map((value) => ({
          value,
        })),
        metricValues: [{ value: "14" }, { value: "3" }],
      },
    ],
  };
  assert.deepEqual(parsePages(result, false, "previous"), [
    ["/post", "click", 14, 3, "previous"],
  ]);
  assert.throws(() => parsePages(result, true, "previous"));
  assert.throws(() =>
    parsePages({ ...result, rowCount: 2 }, false, "previous"),
  );
  assert.throws(() =>
    parsePages(
      {
        ...result,
        metadata: { ...result.metadata, subjectToThresholding: true },
      },
      false,
      "previous",
    ),
  );
});
