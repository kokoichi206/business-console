import assert from "node:assert/strict";
import { test } from "node:test";
import { parseEvents } from "../apps/api/siteEvents.ts";
void test("サイトの集計では期間外の行と欠落のある応答を拒否する", () => {
  const date = "2026-12-29";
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
  assert.throws(() => parseEvents(report, "2026-12-30", "2026-12-30"));
  assert.throws(() => parseEvents({ ...report, rowCount: 2 }, date, date));
  assert.throws(() =>
    parseEvents(
      { ...report, metadata: { ...metadata, subjectToThresholding: true } },
      date,
      date,
    ),
  );
});
