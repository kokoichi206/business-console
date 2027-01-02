import initSqlJs from "sql.js/dist/sql-wasm-browser.js";
import wasm from "sql.js/dist/sql-wasm-browser.wasm";
import { counts } from "@business-console/contracts/social";
import { publicationSnapshot } from "@business-console/db";
import type { D1Database } from "@cloudflare/workers-types";
import { chartPoints, chartSelect, ChartError } from "./chartSql.ts";

export async function withPublications<T>(
  db: D1Database,
  read: (query: (input: string) => ReturnType<typeof chartPoints>) => T,
) {
  const SQL = await initSqlJs({
    instantiateWasm(imports, ready) {
      const instance = new WebAssembly.Instance(wasm, imports);
      ready(instance);
      return instance.exports;
    },
  });
  const snapshot = await publicationSnapshot(db);
  const local = new SQL.Database();
  try {
    const metrics = Object.keys(counts.shape).map(
      (key) =>
        `json_extract(json_extract(value,'$.metrics'),'$.${key}') AS ${key}`,
    );
    local.run("CREATE TABLE snapshot (kind TEXT PRIMARY KEY, payload TEXT)");
    for (const [name, rows] of Object.entries(snapshot)) {
      local.run("INSERT INTO snapshot VALUES (?,?)", [
        name,
        JSON.stringify(rows),
      ]);
      const fields =
        name === "posts"
          ? [
              "id",
              "account",
              "external_key",
              "post_id",
              "published",
              "text",
              "url",
              "status",
            ]
          : ["id", "at"];
      const columns = fields.map(
        (key) => `json_extract(value,'$.${key}') AS "${key}"`,
      );
      local.run(
        `CREATE TABLE ${name} AS SELECT ${[...columns, ...metrics].join(",")} FROM snapshot,json_each(snapshot.payload) WHERE kind='${name}'`,
      );
    }
    local.run("DROP TABLE snapshot");
    local.run("CREATE INDEX by_post ON samples(id,at)");
    local.run("PRAGMA query_only=ON");
    return read((input) => {
      const query = chartSelect(input);
      let result;
      try {
        result = local.exec(query);
      } catch (error) {
        throw new ChartError(
          error instanceof Error
            ? error.message
            : "SQLite の構文を確認してください。",
        );
      }
      return chartPoints(result[0]?.values ?? []);
    });
  } finally {
    local.close();
  }
}
