import { test } from "node:test";
import assert from "node:assert/strict";
import { definition, querySpec } from "@business-console/contracts/bi";
import { buildQuery, WaitingForExport } from "../apps/api/warehouse.ts";
const cfg = {
  host: "example.org",
  project: "demo-project",
  property: "123",
  first: "2026-01-01",
};
const saved = definition.parse({
  source: "stream",
  board: "テスト",
  title: "人数",
  days: 1,
  frequency: 15,
  measure: "users",
  event: "start",
  group: "path",
  grain: "half",
  chart: "bar",
  country: "",
  channel: "",
  denominator: "",
  limit: 10,
  path: "/demo/",
});
const q = querySpec(saved);
const now = new Date("2026-02-01T15:00:00Z");
void test("日本時間の日付で単一の出力を選び前日分を混ぜない", () => {
  const tables = new Set(["events_20260201"]);
  assert.throws(() => buildQuery(cfg, q, tables, now), WaitingForExport);
  tables.add("events_intraday_20260202");
  const { query } = buildQuery(cfg, q, tables, now);
  assert.match(query, /events_intraday_20260202/);
  assert.match(query, /COUNT\(DISTINCT user_pseudo_id\)/);
  assert.doesNotMatch(query, /20260201|analytics_reports|UNION|\/demo\//);
  tables.add("events_20260202");
  const daily = buildQuery(cfg, q, tables, now).query;
  assert.match(daily, /events_20260202/);
  assert.doesNotMatch(daily, /intraday/);
  assert.equal(definition.safeParse({ ...saved, days: 2 }).success, false);
});
