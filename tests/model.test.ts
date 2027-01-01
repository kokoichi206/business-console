import { test } from "node:test";
import assert from "node:assert/strict";
import {
  gameMinute,
  readCsv,
  ranges,
} from "../apps/web/features/import/csv.ts";
import { batch } from "@business-console/contracts/publications";
void test("公開済みの許可項目だけを抽出する", () => {
  const data = readCsv(
    [
      "媒体,投稿 ID,状態,アカウント,公開日時,公開 URL,備考\nX,1,公開,example,2026-11-30,https://example.org/a,private\nX,2,予約,example,2026-12-31,https://example.org/b,private",
    ],
    [],
  );
  assert.equal(data.posts.length, 1);
  assert.equal(JSON.stringify(data.posts).includes("private"), false);
  assert.equal(batch.safeParse(data.posts).success, true);
  for (const url of ["javascript:alert(1)", "https://example.org/?token=bad"])
    assert.equal(batch.safeParse([{ ...data.posts[0], url }]).success, false);
});
void test("同日の観測値だけを使い単独点と増加ゼロを区別する", () => {
  const games = new Map([
    [
      "a",
      new Map([
        [gameMinute.parse("2026-12-01 23:59"), 99],
        [gameMinute.parse("2026-12-02 00:05"), 1],
        [gameMinute.parse("2026-12-02 02:20"), 1],
      ]),
    ],
  ]);
  assert.equal(ranges(games, 1)[0]?.delta, null);
  assert.equal(ranges(games, 3)[0]?.delta, 0);
  assert.equal(ranges(games, 24)[0]?.values.length, 2);
});
