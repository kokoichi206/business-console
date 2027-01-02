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
    d1Databases: [
      "DB",
      "UPGRADE",
      "BI_UPGRADE",
      "BI_CRON",
      "BI_PAGE",
      "BI_PAUSE",
    ],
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

async function firstPage(store: D1Database) {
  return (
    await repo.boardPage(store, {
      board: "",
      include: true,
      offset: 0,
    })
  ).cards;
}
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

void test("BI の同時更新と古い編集を拒否し失敗時は直近の成功を残す", async () => {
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
  const [card] = await firstPage(db);
  assert.ok(card);
  assert.deepEqual(card.result, data);
  assert.equal(card.failure, "失敗");
  assert.equal((await repo.biHistory(db, key.id)).length, 2);
  const stale = await start();
  assert.ok(stale);
  const updated = await repo.saveQuery(db, { ...def, days: 14 }, key);
  assert.ok(updated);
  await repo.finishQuery(db, stale, { data, through: null, bytes: 0 });
  assert.equal((await firstPage(db))[0]?.result, null);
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

void test("既存のグラフを移行し集計中に分類を変えても実測値と履歴を維持する", async () => {
  const legacy = await runtime.getD1Database("BI_UPGRADE");
  await applyTestMigrations(legacy, migrations.slice(0, 9));
  const insert =
    "INSERT INTO bi_queries (id,revision,definition,result,updated,attempted) VALUES (?, ?, ?, ?, 100, 150)";
  const data = [{ label: "昨日", value: 13 }];
  const args = [crypto.randomUUID(), JSON.stringify(def), JSON.stringify(data)];
  await legacy
    .prepare(insert)
    .bind("old", ...args)
    .run();
  await applyTestMigrations(legacy, migrations.slice(9));
  await legacy
    .prepare(insert)
    .bind("during", ...args)
    .run();
  const [before, during] = await firstPage(legacy);
  assert.ok(before && during);
  assert.deepEqual(before.tags, []);
  assert.deepEqual(during.tags, []);
  assert.deepEqual(before.result, data);
  const active = await repo.beginQuery(
    legacy,
    before.id,
    before.revision,
    Date.now(),
  );
  assert.ok(active);
  const changed = {
    ...def,
    board: "集客",
    title: "アクセス",
    chart: "table" as const,
  };
  const saved = await repo.saveQuery(legacy, changed, before, ["流入", "広告"]);
  assert.ok(saved && !saved.needsRun);
  const [card] = await firstPage(legacy);
  assert.ok(card?.running);
  assert.deepEqual(card.tags, ["流入", "広告"]);
  assert.equal(card.updated, 100);
  assert.equal(card.attempted, active.started);
  assert.deepEqual(card.result, data);
  assert.equal(await repo.saveQuery(legacy, def, before, []), null);
  assert.deepEqual((await firstPage(legacy))[0]?.tags, ["流入", "広告"]);
  await repo.finishQuery(legacy, active, { data, through: "昨日", bytes: 10 });
  const next = await repo.saveQuery(legacy, changed, saved, []);
  assert.ok(next && !next.needsRun);
  const [updated] = await firstPage(legacy);
  assert.deepEqual(updated?.tags, []);
  assert.deepEqual(updated?.result, data);
  assert.equal(updated?.through, "昨日");
  assert.equal((await repo.biHistory(legacy, before.id)).length, 1);
  const total = await repo.saveQuery(
    legacy,
    { ...changed, chart: "number" },
    next,
  );
  assert.ok(total?.needsRun);
  assert.equal((await firstPage(legacy))[0]?.result, null);
});

void test("BI 定期実行は手動を除き期限に達した集計の ID と版と判定時刻だけを読む", async () => {
  const store = await runtime.getD1Database("BI_CRON");
  await applyTestMigrations(store);
  const now = 100000000;
  for (const [id, frequency, elapsed, failure] of [
    ["manual", 0, null, null],
    ["new", 15, null, null],
    ["retry", 1440, 60, "失敗"],
    ["later", 1440, 60, null],
    ["soon", 15, 14, null],
    ["hour", 60, 60, null],
  ] as const) {
    await store
      .prepare(
        "INSERT INTO bi_queries (id,revision,definition,attempted,failure,result) VALUES (?,?,?,?,?,?)",
      )
      .bind(
        id,
        id,
        JSON.stringify({ ...def, frequency }),
        elapsed === null ? null : now - elapsed * 60000,
        failure,
        "not read",
      )
      .run();
  }
  const due = await repo.dueQueries(store, now);
  assert.deepEqual(
    due.sort((a, b) => a.id.localeCompare(b.id)),
    ["hour", "new", "retry"].map((id) => ({
      id,
      revision: id,
      before: now + 30000 - (id === "new" ? 15 : 60) * 60000,
    })),
  );
});

void test("BI の一覧は条件に合うページだけを読み速報は変更のある分だけを返す", async () => {
  const store = await runtime.getD1Database("BI_PAGE");
  await applyTestMigrations(store);
  const input = { board: "", include: true, offset: 0 };
  const data = [{ label: "今", value: 1 }];
  for (let i = 0; i < 28; i++) {
    const d =
      i < 6
        ? { ...def, source: "stream", measure: "events", days: 1 }
        : { ...def, board: i < 22 ? "試験" : "別件" };
    await store
      .prepare(
        "insert into bi_queries(id,revision,definition,result) values(?,?,?,?)",
      )
      .bind(
        String(i),
        "rev",
        JSON.stringify(d),
        i < 8 ? JSON.stringify(data) : "invalid",
      )
      .run();
  }
  await store
    .prepare(
      "INSERT INTO bi_query_tags(queryId, tag) VALUES ('2','体験版'),('2','流入'),('4','体験版')",
    )
    .run();
  const first = await repo.boardPage(store, input);
  assert.equal(first.total, 28);
  assert.equal(first.cards.length, 8);
  assert.equal(first.hasStream, true);
  const single = await repo.boardPage(store, {
    ...input,
    board: "流入",
  });
  assert.deepEqual(
    single.cards.map((c) => c.id),
    ["2"],
  );
  const live = first.cards.slice(0, 6);
  assert.deepEqual(await repo.streamChanges(store, live), []);
  await store.prepare("UPDATE bi_queries SET updated=30 WHERE id='1'").run();
  assert.deepEqual(
    (await repo.streamChanges(store, live))?.map((c) => c.id),
    ["1"],
  );
  await store
    .prepare("UPDATE bi_queries SET revision='new' WHERE id='2'")
    .run();
  assert.equal(await repo.streamChanges(store, live), null);
  await store.prepare("UPDATE bi_queries SET result=NULL").run();
  const more = await repo.boardPage(store, { ...input, offset: 8 });
  assert.equal(more.cards.length, 8);
  assert.equal(more.cards[0]?.id, "8");
  const last = await repo.boardPage(store, {
    ...input,
    include: false,
    board: "試験",
    offset: 8,
  });
  assert.equal(last.total, 16);
  assert.ok(last.hasStream);
  assert.equal(last.cards.length, 8);
  assert.equal(last.cards[0]?.id, "14");
  assert.equal(await repo.deleteQuery(store, "2", "new"), true);
  const remaining = await repo.boardPage(store, { ...input, board: "体験版" });
  assert.deepEqual(
    remaining.cards.map((c) => c.id),
    ["4"],
  );
  assert.ok(!remaining.tags.includes("流入"));
  assert.equal(
    await store.prepare("select count(*) n from bi_query_tags").first("n"),
    1,
  );
});

void test("BI の休止中は自動実行と再試行を止め、手動更新だけを受け付ける", async () => {
  const store = await runtime.getD1Database("BI_PAUSE");
  await applyTestMigrations(store);
  const at = (clock: string) => Date.parse("2027-01-02T" + clock + ":00+09:00");
  const day = await repo.saveQuery(store, {
    ...def,
    frequency: 15,
    pause: { cycle: "day", start: "23:30", end: "07:06" },
  });
  const hourly = await repo.saveQuery(store, {
    ...def,
    frequency: 15,
    pause: { cycle: "hour", start: "51", end: "06" },
  });
  const midday = await repo.saveQuery(store, {
    ...def,
    frequency: 15,
    pause: { cycle: "day", start: "12:06", end: "12:36" },
  });
  const minute = await repo.saveQuery(store, {
    ...def,
    frequency: 15,
    pause: { cycle: "hour", start: "06", end: "21" },
  });
  assert.ok(day && hourly && midday && minute);
  const due = async (id: string, clock: string) =>
    (await repo.dueQueries(store, at(clock))).some((row) => row.id === id);
  for (const [record, from, inside, to] of [
    [day, "23:30", "00:21", "07:06"],
    [hourly, "01:51", "02:05", "02:06"],
    [midday, "12:06", "12:35", "12:36"],
    [minute, "11:06", "11:20", "11:21"],
  ] as const) {
    assert.equal(await due(record.id, from), false);
    assert.equal(await due(record.id, inside), false);
    assert.equal(await due(record.id, to), true);
  }
  const prior = (await repo.dueQueries(store, at("23:29"))).find(
    (row) => row.id === day.id,
  );
  assert.ok(prior);
  assert.equal(
    await repo.beginQuery(
      store,
      day.id,
      day.revision,
      at("23:30"),
      prior.before,
    ),
    null,
  );
  const manual = await repo.beginQuery(
    store,
    day.id,
    day.revision,
    at("23:30"),
  );
  assert.ok(manual);
  await repo.finishQuery(store, manual, { failure: "試験" });
  assert.equal(await due(day.id, "23:51"), false);
  assert.equal((await repo.biHistory(store, day.id)).length, 1);
});

void test("手動履歴を本人の比較に返し転送済み行だけを次の同期から除く", async () => {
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
  assert.equal((await repo.manualHistory(db, "demo")).length, 1);
  assert.deepEqual(await repo.manualHistory(db, "other"), []);
  assert.equal((await repo.socialUsage(db, 0))?.used, 0);
  const pending = await repo.pendingHistory(db, "manual");
  assert.equal(pending.length, 1);
  await repo.markHistory(db, "manual", pending);
  assert.deepEqual(await repo.pendingHistory(db, "manual"), []);
  assert.deepEqual(await repo.pendingHistory(db, "api"), []);
  assert.deepEqual(await repo.dueSocial(db, 10), []);
});
