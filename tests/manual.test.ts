import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { migrations } from "../packages/db/migrations.ts";
import { observations, importSql } from "../apps/import-history/convert.ts";
import { mergeHistory } from "../apps/web/features/social/manual.ts";
const head =
  "媒体,投稿 ID,確認日時,集計対象期間,累計または期間値,指標,値,単位,出典,備考\n";
const id = "1800000000000000001";
function read(time: string, value: string, note = "") {
  return observations(
    [
      head +
        "X," +
        id +
        "," +
        time +
        ",公開後,累計,Impressions," +
        value +
        ",回,https://x.com/demo/status/" +
        id +
        "/analytics," +
        note,
    ],
    "demo",
  );
}
void test("管理画面の丸め表示を残し同時刻の API を優先する", () => {
  const a = read("2026-10-01 10:00", "12300", "画面の 12.3K を換算。概算。");
  const at = Date.parse("2026-10-01T01:00:00Z");
  assert.deepEqual(a, read("2026-10-01T01:00Z", "12300", "12.3K"));
  assert.equal(a[0]?.values.impression_count?.raw, "12.3K");
  assert.deepEqual(mergeHistory([], a, id)[0]?.rounded, ["impression_count"]);
  const api = [{ at, metrics: { impression_count: 0 }, error: null }];
  assert.deepEqual(mergeHistory(api, a, id), api);
  assert.equal(mergeHistory([], read("2026-10-01 10 時台", "1"), id).length, 0);
  assert.equal(
    mergeHistory([], read("2026-10-01 10:00", ""), id)[0]?.metrics,
    null,
  );
  assert.equal(read("2026-10-01T10:00:01.123+09:00", "0")[0]?.at, at + 1123);
});
void test("手動観測の再送は冪等で異なる値は拒否し取得対象を増やさない", () => {
  const db = new DatabaseSync(":memory:");
  for (const m of migrations) db.exec(m.sql);
  db.exec(
    "INSERT INTO social_accounts(account,name,organization,channel,user,credential,expires) VALUES('demo','sample','org','ch','1','fake','2028-01-01')",
  );
  const sql = importSql("demo", read("2026-10-01 10:00", "0"));
  db.exec(sql);
  db.exec(sql);
  assert.throws(
    () => db.exec(importSql("demo", read("2026-10-01 10:00", "2"))),
    /NOT NULL/,
  );
  assert.equal(db.prepare("select count(*) n from social_manual").get()?.n, 1);
  assert.equal(db.prepare("select count(*) n from social_posts").get()?.n, 0);
  assert.equal(db.prepare("select count(*) n from social_samples").get()?.n, 0);
  db.close();
});
