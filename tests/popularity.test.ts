import assert from "node:assert/strict";
import { test } from "node:test";
import { weeklyStarts, previousWindow } from "../apps/api/popularity.ts";
void test("直近の週間開始人数だけを渡し、回数や前週を含めない", () => {
  assert.deepEqual(
    weeklyStarts([
      ["/abc/", "level_start", 44, 7, "recent"],
      ["/abc/", "level_start", 30, 4, "previous"],
      ["/abc/", "level_end", 10, 6, "recent"],
    ]),
    { "/abc/": 7 },
  );
  assert.throws(() => weeklyStarts(null));
});
void test("隣接する 5 分間だけを比較し、古い定時処理は上書きしない", () => {
  const last = { version: 1, observed: 5000, active5: { one: 9 } };
  assert.deepEqual(previousWindow(last, new Date(300001)), last.active5);
  assert.equal(previousWindow(last, new Date(601000)), null);
  assert.equal(previousWindow(null, new Date(300000)), null);
  assert.throws(() => previousWindow(last, new Date(4999)));
});
