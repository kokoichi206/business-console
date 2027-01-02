import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { migrations } from "../packages/db/migrations.ts";
import { observations, importSql } from "../apps/import-history/convert.ts";
import { mergeHistory } from "../apps/web/features/social/manual.ts";
import { generateKeyPairSync } from "node:crypto";
import {
  Miniflare,
  Response as WorkerResponse,
  convertV4MiniflareOptions,
} from "miniflare";
import { workerModules } from "./workerModules.ts";
import { applyTestMigrations } from "@business-console/db/testing";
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
void test("Worker は転送先に実績を送らず完了後だけ複製済みにする", async () => {
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  let redirect = true;
  const calls: string[] = [];
  const mf = new Miniflare(
    convertV4MiniflareOptions({
      compatibilityDate: "2026-12-01",
      modules: await workerModules({
        stdin: {
          contents:
            'import {archiveSocial} from "./apps/api/socialArchive.ts";export default {async fetch(r,env){try{await archiveSocial(env);return new Response("ok")}catch(e){return new Response(e.message)}}}',
          resolveDir: process.cwd(),
        },
      }),
      d1Databases: ["DB"],
      bindings: {
        SOCIAL_WRITER: JSON.stringify({
          project_id: "demo",
          client_email: "writer@example.com",
          private_key: privateKey.export({ type: "pkcs8", format: "pem" }),
        }),
      },
      outboundService: (req) => {
        if (req.url === "https://oauth2.googleapis.com/token")
          return WorkerResponse.json({ access_token: "example" });
        calls.push(req.url);
        return redirect
          ? WorkerResponse.redirect("https://example.org/other", 307)
          : WorkerResponse.json({ jobComplete: true, numDmlAffectedRows: "1" });
      },
    }),
  );
  try {
    const db = await mf.getD1Database("DB");
    await applyTestMigrations(db);
    await db
      .prepare(
        "INSERT INTO social_accounts(account,name,organization,channel,user,credential,expires) VALUES('demo','sample','org','ch','1','fake','2028-01-01')",
      )
      .run();
    await db
      .prepare(
        "INSERT INTO social_manual(account,post_id,published,at,source,resolution,valuesJson,imported) VALUES('demo','123',1,2,'x_public','minute','{}',3)",
      )
      .run();
    const tick = async () =>
      (await mf.dispatchFetch("https://example.org/")).text();
    assert.equal(await tick(), "Social archive HTTP 307");
    redirect = false;
    assert.equal(await tick(), "ok");
    assert.equal(await tick(), "ok");
    assert.deepEqual(
      calls,
      Array(2).fill(
        "https://bigquery.googleapis.com/bigquery/v2/projects/demo/queries",
      ),
    );
  } finally {
    await mf.dispose();
  }
});
