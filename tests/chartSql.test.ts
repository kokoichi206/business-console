import { test } from "node:test";
import assert from "node:assert/strict";
import { bigQueryChart } from "../apps/api/warehouse.ts";
import { ChartError } from "../apps/api/chartSql.ts";

const cfg = { project: "demo", property: "123" };
const checked = {
  statementType: "SELECT",
  schema: { fields: [{ type: "INTEGER" }] },
};
void test("BigQuery の検査結果で読み取りを確認できなければ実行しない", async (t) => {
  let response: unknown;
  const probe = t.mock.method(
    globalThis,
    "fetch",
    (url: string, init: { body: string }) => {
      assert.match(url, /\/jobs$/);
      assert.match(init.body, /"dryRun":true/);
      return Response.json({ statistics: { query: response } });
    },
  );
  for (const text of [
    "UPDATE t SET n=1",
    "DELETE FROM t",
    "SELECT 1; DELETE FROM t",
    "SELECT * FROM EXTERNAL_QUERY('x','y')",
  ]) {
    await assert.rejects(bigQueryChart(cfg, "token", text), /SELECT/);
  }
  assert.equal(probe.mock.callCount(), 0);
  const table = {
    projectId: cfg.project,
    datasetId: "analytics_reports",
    tableId: "minute_events",
  };
  for (response of [
    {},
    ...["SCRIPT", "UPDATE", "DELETE", "INSERT", "CREATE_TABLE_AS_SELECT"].map(
      (statementType) => ({ ...checked, statementType }),
    ),
    { ...checked, referencedRoutines: [{}] },
    {
      ...checked,
      referencedTables: [table, { ...table, projectId: "unknown" }],
    },
    { ...checked, referencedTables: [{ ...table, datasetId: "other" }] },
    { ...checked, schema: { fields: [{ type: "STRING" }] } },
  ]) {
    await assert.rejects(bigQueryChart(cfg, "token", "SELECT 1"), ChartError);
  }
});
void test("BigQuery では検査した SELECT と処理上限をそのまま実行する", async (t) => {
  const query = {
    query: "SELECT * FROM (\nSELECT 42\n) AS chart_rows LIMIT 721",
    useLegacySql: false,
    maximumBytesBilled: "536870912",
  };
  let type: string;
  const probe = t.mock.method(
    globalThis,
    "fetch",
    (url: string, init: { body: string }) => {
      const body: unknown = JSON.parse(init.body);
      if (url.endsWith("/jobs")) {
        assert.partialDeepStrictEqual(body, {
          configuration: { dryRun: true, query },
        });
        return Response.json({
          statistics: { query: { ...checked, schema: { fields: [{ type }] } } },
        });
      }
      assert.match(url, /\/queries$/);
      assert.partialDeepStrictEqual(body, query);
      return Response.json({
        jobComplete: true,
        totalRows: "1",
        totalBytesProcessed: "0",
        rows: [{ f: [{ v: "42" }] }],
      });
    },
  );
  for (type of ["INTEGER", "INT64", "FLOAT", "FLOAT64"]) {
    const { data } = await bigQueryChart(cfg, "token", "SELECT 42;");
    assert.deepEqual(data, [{ label: "合計", value: 42 }]);
  }
  assert.equal(probe.mock.callCount(), 8);
});
