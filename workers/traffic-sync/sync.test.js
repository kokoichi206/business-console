import { completedJob } from "./sync.js";
import test from "node:test";
import assert from "node:assert/strict";
import { windows, slices, sql, names, iso } from "./sync.js";
test("直近の完了した 15 分境界までの 1 時間を対象にする", () => {
  const [[a, b]] = windows(Date.parse("2027-01-02T00:19:00+09:00"), false);
  assert.deepEqual(
    [iso(a), iso(b)],
    ["2027-01-01T14:15:00Z", "2027-01-01T15:15:00Z"],
  );
});
test("日本時間で直前の 3 日間を隙間なく補正する", () => {
  const ranges = windows(Date.parse("2027-01-02T02:09:00+09:00"), true);
  assert.equal(ranges.length, 72);
  assert.equal(iso(ranges[0][1]), "2027-01-01T15:00:00Z");
  assert.equal(iso(ranges.at(-1)[0]), "2026-12-29T15:00:00Z");
  ranges.forEach(([a, b], i) => {
    assert.equal(b - a, 3600000);
    if (i) assert.equal(ranges[i - 1][0], b);
  });
});
test("件数上限では親を捨てて分単位で分割する", async () => {
  const saved = [];
  const n = await slices(
    0,
    180000,
    async (a, b) => (b - a > 120000 ? Array(10000) : [[a, b]]),
    (rows) => saved.push(...rows),
  );
  assert.equal(n, 2);
  assert.deepEqual(saved, [
    [0, 60000],
    [60000, 180000],
  ]);
  await assert.rejects(
    slices(
      0,
      60000,
      async () => Array(10000),
      () => assert.fail(),
    ),
    /row limit/,
  );
});
test("取得途中の失敗を成功にしない", async () => {
  await assert.rejects(
    slices(
      0,
      120000,
      async () => [1],
      async () => {
        throw Error("upload");
      },
    ),
    /upload/,
  );
});
test("置換区間を揃えて全表の件数を確かめてから確定する", () => {
  const statement = sql(
    { project: "example", dataset: "reports" },
    names.map((name) => ({ name, tableId: "staged_" + name, count: 8 })),
    0,
    60000,
  );
  assert.equal(names.length, 7);
  assert.ok(statement.startsWith("BEGIN TRANSACTION;"));
  assert.ok(statement.endsWith("COMMIT TRANSACTION;"));
  assert.equal(statement.match(/ASSERT @@row_count = 8;/g).length, 7);
  assert.equal(
    statement.match(
      /datetimeMinute >= TIMESTAMP '1970-01-01T00:00:00Z' AND datetimeMinute < TIMESTAMP '1970-01-01T00:01:00Z'/g,
    ).length,
    14,
  );
});
test("完了応答にエラーがあれば警告とジョブ失敗を区別する", async () => {
  const result = { jobReference: { jobId: "example" }, errors: [{}] };
  await assert.rejects(
    completedJob(
      async () => ({ status: { errorResult: { reason: "invalidQuery" } } }),
      result,
    ),
    /invalidQuery/,
  );
  assert.equal(
    await completedJob(async () => ({ status: {} }), result),
    "example",
  );
});
