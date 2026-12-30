import { test } from "node:test";
import assert from "node:assert/strict";
import { compareRows } from "../apps/web/features/sites/compareRows.ts";
import {
  eventColumns,
  rankPaths,
} from "../apps/web/features/sites/weeklyGames.ts";

const paths = compareRows([
  ["/d", "level_start", 4, 2, "previous"],
  ["/b", "level_start", 8, 5, "recent"],
  ["/a", "level_start", 8, 2, "recent"],
  ["/c", "level_start", 0, 0, "recent"],
  ["/", "page_view", 1, 1, "recent"],
]);

void test("両週のイベントから主要な列を左に並べて未定義の列も残す", () => {
  const columns = eventColumns([
    "custom",
    "share",
    "page_view",
    "level_end",
    "level_start",
  ]);
  assert.deepEqual(
    columns.map((c) => c.name),
    ["level_start", "level_end", "page_view", "share", "custom"],
  );
  assert.deepEqual(columns.at(-1), {
    name: "custom",
    label: "custom",
    group: "その他",
  });
});
void test("同値はパス順で集計のない行は昇順でも降順でもゼロより後に置く", () => {
  for (const ascending of [true, false]) {
    const { rest } = rankPaths(paths, "level_start", 2, ascending, []);
    assert.deepEqual(
      rest.map((r) => r.path),
      ascending ? ["/c", "/a", "/b", "/", "/d"] : ["/a", "/b", "/c", "/", "/d"],
    );
    assert.deepEqual(
      rest.map((r) => r.rank),
      [1, 2, 3, undefined, undefined],
    );
  }
});
void test("人数順での順位を保ち選択順で固定して解除した行を元の位置に戻す", () => {
  const { fixed, rest } = rankPaths(paths, "level_start", 3, false, [
    "/d",
    "/a",
    "/b",
  ]);
  assert.deepEqual(
    fixed.map((r) => [r.path, r.rank]),
    [
      ["/d", undefined],
      ["/a", 2],
      ["/b", 1],
    ],
  );
  assert.deepEqual(
    rest.map((r) => r.path),
    ["/c", "/"],
  );
  assert.deepEqual(
    rankPaths(paths, "level_start", 3, false, ["/d", "/a"]).rest.map(
      (r) => r.path,
    ),
    ["/b", "/c", "/"],
  );
});
