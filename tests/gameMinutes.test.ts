import assert from "node:assert/strict";
import { test } from "node:test";
import { readGameMinutes } from "../apps/api/gameMinutes.ts";
const cell = (value: string) => ({ value });
const row = (ago: string, title: string) => ({
  dimensionValues: [cell(ago), cell(title)],
  metricValues: [cell("8"), cell("5")],
});
void test("速報の直前 29 分を古い順に並べて未報告の分を区別する", () => {
  const bins = readGameMinutes({
    rowCount: 2,
    rows: [row("01", "Forest"), row("29", "Sea")],
  });
  assert.equal(bins.length, 29);
  assert.deepEqual(bins[0], [["Sea", 8, 5]]);
  assert.deepEqual(bins[1], []);
  assert.deepEqual(bins.at(-1), [["Forest", 8, 5]]);
  assert(readGameMinutes({}).every((bin) => bin.length === 0));
});
void test("不完全な明細や重複した分とタイトルを保存しない", () => {
  const first = row("01", "Example");
  for (const rows of [
    [first],
    [first, first],
    [first, row("30", "A")],
    [first, row("00", "A")],
    [first, row("02", "(other)")],
  ])
    assert.throws(() => readGameMinutes({ rows, rowCount: 2 }));
});
