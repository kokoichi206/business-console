import { storedPoint } from "@business-console/contracts/analytics";
import {
  calendarDay,
  dateKey,
  jstDay,
  utcTimestamp,
} from "@business-console/contracts/time";
import type { Account } from "@business-console/contracts/google";
import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import type { D1Database } from "@cloudflare/workers-types";
import { migrations } from "./migrations.ts";
import { applyTestMigrations } from "./testDatabase.ts";
import { type Publication } from "@business-console/contracts/publications";
import * as repo from "./src/index.ts";

const runtime = new Miniflare(
  convertV4MiniflareOptions({
    modules: true,
    script: "export default {}",
    d1Databases: ["DB", "UPGRADE"],
  }),
);
let db: D1Database;
before(async () => {
  db = await runtime.getD1Database("DB");
  await applyTestMigrations(db);
});
after(() => runtime.dispose());

const first: Publication = {
  channel: "Web",
  target: "demo",
  id: "1",
  published: calendarDay.parse("2026-01-01"),
  url: "https://example.com/a",
  metrics: [],
};
const metric = {
  at: utcTimestamp.parse("2026-01-02T00:00:00Z"),
  name: "rate",
  value: 0.5,
  unit: "%",
};
void test("同じ ID の別媒体を分離し再取り込みで同じ指標だけを更新する", async () => {
  assert.equal(await repo.latestObservation(db), null);
  const other: Publication = {
    ...first,
    channel: "X",
    published: calendarDay.parse("2026-01-03"),
    metrics: [metric],
  };
  const base = {
    ...first,
    metrics: [metric, { ...metric, unit: "回", value: 0 }],
  };
  await repo.importPublications(db, [base, other]);
  const next = {
    ...metric,
    at: utcTimestamp.parse("2026-01-04T00:00:00Z"),
    value: 0.75,
  };
  const updated = {
    ...first,
    target: "renamed",
    metrics: [{ ...metric, value: 0.25 }, next],
  };
  await repo.importPublications(db, [updated]);
  const rows = await repo.listPublications(db);
  assert.deepEqual(rows[0], other);
  assert.deepEqual(rows[1]?.metrics[0], next);
  assert.deepEqual(
    rows[1]?.metrics.slice(1).sort((a, b) => a.value - b.value),
    [
      { ...metric, unit: "回", value: 0 },
      { ...metric, value: 0.25 },
    ],
  );
  assert.equal(await repo.latestObservation(db), next.at);
  assert.deepEqual(await repo.targets(db), [
    { channel: "Web", target: "renamed" },
    { channel: "X", target: "demo" },
  ]);
  assert.deepEqual(await repo.metricsFor(db, "Web", "demo"), []);
  assert.deepEqual(await repo.metricsFor(db, "X", "demo"), [
    { id: "1", published: other.published, ...metric },
  ]);
});
void test("一括保存の 2 文目が失敗しても親レコードを残さない", async () => {
  await db
    .prepare(
      "CREATE TRIGGER reject_sample BEFORE INSERT ON observations WHEN NEW.id='invalid' BEGIN SELECT RAISE(ABORT,'reject_sample'); END",
    )
    .run();
  await assert.rejects(
    repo.importPublications(db, [
      { ...first, id: "invalid", metrics: [metric] },
    ]),
    /reject_sample/,
  );
  assert.equal(
    (await repo.listPublications(db)).some((p) => p.id === "invalid"),
    false,
  );
  await db.prepare("DROP TRIGGER reject_sample").run();
});
void test("大量の観測値から対象の最新 100 件だけを降順に返す", async () => {
  const metrics = Array.from({ length: 250 }, (_, i) => ({
    ...metric,
    value: i,
    at: utcTimestamp.parse(new Date(Date.UTC(2026, 2, 1, 0, i)).toISOString()),
  }));
  await repo.importPublications(db, [
    { ...first, id: "bulk", target: "bulk", metrics },
    { ...first, id: "empty", target: "bulk" },
  ]);
  const rows = await repo.metricsFor(db, "Web", "bulk");
  assert.deepEqual(
    rows.map((r) => r.value),
    Array.from({ length: 100 }, (_, i) => 249 - i),
  );
  assert.deepEqual(
    (await repo.listPublications(db)).find((p) => p.id === "empty")?.metrics,
    [],
  );
});
void test("同期の二重起動を防ぎ古い実行の終了で新しい実行を上書きしない", async () => {
  assert(await repo.acquireSync(db, "run", new Date(100), new Date(0)));
  assert.equal(
    await repo.acquireSync(db, "run", new Date(200), new Date(100)),
    false,
  );
  assert(await repo.acquireSync(db, "run", new Date(201), new Date(101)));
  await repo.finishSync(db, "run", new Date(100), new Date(210), "old");
  assert.deepEqual(
    (await repo.gameHistory(db, "run", jstDay.parse("1970-01-01"))).last,
    {
      started: new Date(201),
      finished: null,
      error: null,
    },
  );
  await repo.finishSync(db, "run", new Date(201), new Date(220), "failed");
  assert(await repo.acquireSync(db, "run", new Date(221), new Date(121)));
});
void test("日別保存の新旧判定と期間境界および公開日時の更新と削除", async () => {
  const row = {
    scope: "a",
    day: jstDay.parse("2026-01-02"),
    fetched: new Date(2),
    payload: [],
  };
  await repo.saveDay(db, row);
  await repo.saveDay(db, {
    ...row,
    fetched: new Date(1),
    payload: [storedPoint.parse([42, "/demo", "Direct", 1])],
  });
  await repo.saveDay(db, { ...row, scope: "b" });
  await repo.saveDay(db, { ...row, day: jstDay.parse("2026-01-01") });
  await repo.saveLaunch(db, "a", "/demo", new Date(60_000));
  await repo.saveLaunch(db, "a", "/demo", new Date(120_000));
  const result = await repo.gameHistory(db, "a", row.day);
  assert.deepEqual(result.history, [
    { day: row.day, fetched: new Date(2), payload: [] },
  ]);
  assert.deepEqual(result.launches, [
    { path: "/demo", launched: new Date(120_000) },
  ]);
  await repo.saveLaunch(db, "a", "/demo", null);
  assert.deepEqual((await repo.gameHistory(db, "a", row.day)).launches, []);
  assert.equal((await repo.fetchedDays(db, "a")).length, 2);
});
void test("サイトの失敗と遅延した応答では前回成功分を保持する", async () => {
  await repo.saveSite(db, "s", new Date(1), []);
  await repo.saveSite(db, "s", new Date(3), null);
  await repo.saveSite(db, "s", new Date(2), [
    [jstDay.parse("2026-01-01"), "open", 1],
  ]);
  assert.deepEqual(await repo.siteByScope(db, "s"), {
    attempted: new Date(3),
    fetched: new Date(1),
    payload: [],
  });
  await repo.saveSite(db, "s", new Date(3), [
    [jstDay.parse("2026-01-01"), "open", 2],
  ]);
  assert.deepEqual(await repo.siteByScope(db, "s"), {
    attempted: new Date(3),
    fetched: new Date(3),
    payload: [[jstDay.parse("2026-01-01"), "open", 2]],
  });
});
void test("監視の対象と種別ごとに期限切れだけを削除し最新の失敗を返す", async () => {
  const row = {
    scope: "a",
    kind: "live",
    observed: new Date(1),
    payload: "{}",
  } as const;
  await repo.storeSample(db, row, new Date(0));
  await repo.storeSample(db, { ...row, kind: "booth" }, new Date(0));
  await repo.storeSample(db, { ...row, scope: "b" }, new Date(0));
  await repo.storeSample(
    db,
    { ...row, observed: new Date(2), payload: null },
    new Date(2),
  );
  await repo.storeSample(db, { ...row, observed: new Date(2) }, new Date(2));
  assert.deepEqual(await repo.recentSample(db, "a", "live", new Date(2)), {
    observed: new Date(2),
    payload: null,
  });
  assert.equal(
    await repo.recentSample(db, "a", "live", new Date(3)),
    undefined,
  );
  assert.equal(
    (await repo.recentSample(db, "b", "live", new Date(1)))?.observed.getTime(),
    1,
  );
  assert.equal(
    (
      await repo.recentSample(db, "a", "booth", new Date(1))
    )?.observed.getTime(),
    1,
  );
  assert.equal(
    await db.prepare("SELECT count(*) AS n FROM monitor_samples").first("n"),
    3,
  );
});

void test("移行前の 4 本で保存した行を後続のマイグレーションと現行クエリで読み取れる", async () => {
  const legacy = await runtime.getD1Database("UPGRADE");
  await applyTestMigrations(legacy, migrations.slice(0, 4));
  await legacy.batch([
    legacy.prepare(
      "INSERT INTO publications VALUES ('Web','old','demo','2026-01-01','https://example.com/a')",
    ),
    legacy.prepare(
      "INSERT INTO observations VALUES ('Web','old','rate','2026-01-02T00:00:00Z',0.5,'%')",
    ),
    legacy
      .prepare("INSERT INTO analytics_days VALUES ('demo','2026-01-02',10,?)")
      .bind('[[1,"/demo","Direct",2]]'),
    legacy.prepare("INSERT INTO analytics_runs VALUES ('demo',1,2,NULL)"),
    legacy.prepare("INSERT INTO game_launches VALUES ('demo','/demo',60000)"),
    legacy
      .prepare("INSERT INTO site_reports VALUES ('demo',1,1,?)")
      .bind('[["2026-01-02","open",3]]'),
    legacy.prepare("INSERT INTO monitor_samples VALUES ('demo','live',1,NULL)"),
  ]);
  await applyTestMigrations(legacy, migrations.slice(4, 5));
  await repo.saveDay(legacy, {
    scope: "other",
    day: jstDay.parse("2026-01-02"),
    fetched: new Date(15),
    payload: [],
  });
  await applyTestMigrations(legacy, migrations.slice(5));
  assert.deepEqual(await repo.readAudience(legacy, "other"), []);
  await repo.saveDay(legacy, {
    scope: "other",
    day: jstDay.parse("2026-01-02"),
    fetched: new Date(16),
    payload: [],
  });
  assert.deepEqual(await repo.fetchedDays(legacy, "other"), [
    { day: jstDay.parse("2026-01-02"), fetched: new Date(16) },
  ]);
  assert.deepEqual(await repo.listPublications(legacy), [
    { ...first, id: "old", metrics: [metric] },
  ]);
  assert.deepEqual(
    await repo.gameHistory(legacy, "demo", jstDay.parse("2026-01-02")),
    {
      history: [
        {
          day: jstDay.parse("2026-01-02"),
          fetched: new Date(10),
          payload: [[1, "/demo", "Direct", 2]],
        },
      ],
      launches: [{ path: "/demo", launched: new Date(60000) }],
      last: { started: new Date(1), finished: new Date(2), error: null },
    },
  );
  assert.deepEqual(await repo.siteByScope(legacy, "demo"), {
    attempted: new Date(1),
    fetched: new Date(1),
    payload: [["2026-01-02", "open", 3]],
  });
  assert.deepEqual(
    await repo.recentSample(legacy, "demo", "live", new Date(0)),
    {
      observed: new Date(1),
      payload: null,
    },
  );
  await assert.rejects(
    legacy
      .prepare(
        "INSERT INTO observations VALUES ('Web','absent','rate','2026-01-02',1,'%')",
      )
      .run(),
    /FOREIGN KEY/,
  );
  await assert.rejects(
    legacy.prepare("UPDATE analytics_days SET fetched='invalid'").run(),
    /INTEGER/,
  );
});

void test("複数の接続を分離し更新の逆転や再接続前の書き戻しを防ぐ", async () => {
  const a = {
    service: "youtube",
    id: "one",
    name: "同名",
    zone: "America/Los_Angeles",
  } satisfies Account;
  const b = { ...a, id: "two" };
  await repo.connectGoogle(db, a, "first");
  await repo.connectGoogle(db, b, "second");
  const [source] = await repo.googleSources(db, a);
  assert(source);
  const report = {
    service: a.service,
    start: calendarDay.parse("2026-01-01"),
    end: calendarDay.parse("2026-01-28"),
    rows: [],
  };
  await repo.recordGoogleSync(db, source, new Date(10), report);
  await repo.recordGoogleSync(db, source, new Date(20), null);
  await repo.recordGoogleSync(db, source, new Date(15), report);
  assert.deepEqual(await repo.googleReports(db), [
    { ...a, report, attempted: new Date(20), fetched: new Date(10) },
    { ...b, report: null, attempted: null, fetched: null },
  ]);
  await repo.connectGoogle(db, a, "third");
  await repo.recordGoogleSync(db, source, new Date(30), report);
  await repo.disconnectGoogle(db, b);
  assert.deepEqual(await repo.googleReports(db), [
    { ...a, report: null, attempted: null, fetched: null },
  ]);
});

void test("ゲーム別の分単位の履歴を監視用の速報と分けて観測順に読む", async () => {
  for (const observed of [30, 10, 20]) {
    for (const scope of ["demo", "game-minutes:demo", "game-minutes:other"])
      await repo.storeSample(
        db,
        { scope, observed: new Date(observed), kind: "live", payload: "[]" },
        new Date(0),
      );
  }
  assert.deepEqual(
    (await repo.gameMinuteSamples(db, "demo", new Date(10), new Date(30))).map(
      (row) => row.observed.getTime(),
    ),
    [10, 20],
  );
});

void test("日別の利用者はホストごとに保存し遅れて終わった同期で上書きしない", async () => {
  const payload = {
    site: { active: 4, total: 5 },
    returning: null,
    firstSession: null,
    players: null,
    games: [],
  };
  const day = jstDay.parse("2026-12-25");
  const first = { day, fetched: new Date(20), payload };
  await repo.saveAudience(db, "a", [
    first,
    { ...first, day: jstDay.parse("2026-12-24") },
  ]);
  await repo.saveAudience(db, "b", [first]);
  const corrected = {
    day,
    fetched: new Date(30),
    payload: { ...payload, returning: { active: 1, total: 1 } },
  };
  await repo.saveAudience(db, "a", [corrected]);
  await repo.saveAudience(db, "a", [first]);
  assert.deepEqual(await repo.readAudience(db, "a"), [
    { ...first, day: jstDay.parse("2026-12-24") },
    corrected,
  ]);
  assert.deepEqual(await repo.readAudience(db, "b"), [first]);
  assert.equal((await repo.audienceDates(db, "a")).length, 2);
});

void test("当日未反映でも最新の保存日から 28 日と比較用の 7 日を返す", async () => {
  const dates = Array.from({ length: 36 }, (_, i) =>
    dateKey(new Date(Date.UTC(2026, 0, 1 + i))),
  );
  for (let i = 0; i < dates.length; i += 9) {
    await repo.saveAudience(
      db,
      "lag",
      dates.slice(i, i + 9).map((day) => ({
        day,
        fetched: new Date(1),
        payload: {
          site: { active: 1, total: 1 },
          returning: null,
          firstSession: null,
          players: null,
          games: [],
        },
      })),
    );
  }
  assert.deepEqual(
    (await repo.readAudience(db, "lag")).map((row) => row.day),
    dates.slice(1),
  );
});

void test("BI の同時更新と古い編集を拒否し失敗時は直近の成功を残す", async () => {
  const def = {
    board: "試験",
    title: "配信",
    source: "html",
    measure: "requests",
    group: "time",
    grain: "day",
    days: 7,
    frequency: 60,
    chart: "line",
    path: "",
    event: "",
    country: "",
    channel: "",
    denominator: "",
    limit: 5,
  } as const;
  const key = await repo.saveQuery(db, def);
  assert.ok(key);
  const start = () => repo.beginQuery(db, key.id, key.revision, Date.now());
  const first = await start();
  assert.ok(first);
  assert.equal(await start(), null);
  const data = [{ label: "昨日", value: 1 }];
  await repo.finishQuery(db, first, { data, through: null, bytes: 5 });
  const next = await start();
  assert.ok(next);
  await repo.finishQuery(db, next, { failure: "失敗" });
  const [card] = await repo.boards(db);
  assert.ok(card);
  assert.deepEqual(card.result, data);
  assert.equal(card.failure, "失敗");
  assert.equal((await repo.biHistory(db, key.id)).length, 2);
  const stale = await start();
  assert.ok(stale);
  const updated = await repo.saveQuery(db, { ...def, days: 14 }, key);
  assert.ok(updated);
  await repo.finishQuery(db, stale, { data, through: null, bytes: 0 });
  assert.equal((await repo.boards(db))[0]?.result, null);
  assert.equal(await repo.deleteQuery(db, key.id, key.revision), false);
  assert.ok(await repo.deleteQuery(db, key.id, updated.revision));
  assert.deepEqual(await repo.biHistory(db, key.id), []);
});
void test("共通名の再登録で別の X アカウントに切り替わらない", async () => {
  const connection = {
    account: "sample",
    name: "example",
    channel: "alpha",
    organization: "org",
    user: "123",
    credential: "encrypted",
    expires: "2030-12-31",
  };
  assert.ok(await repo.bindSocial(db, connection));
  assert.ok(
    await repo.bindSocial(db, { ...connection, credential: "renewed" }),
  );
  assert.equal(
    await repo.bindSocial(db, { ...connection, channel: "beta", user: "456" }),
    undefined,
  );
  assert.equal((await repo.socialAccount(db, "sample"))?.credential, "renewed");
  assert.deepEqual(await repo.connections(db, true), []);
});
