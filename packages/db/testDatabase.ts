import type { D1Database } from "@cloudflare/workers-types";
import { unstable_splitSqlQuery } from "wrangler";
import { migrations } from "./migrations.ts";

export async function applyTestMigrations(db: D1Database, steps = migrations) {
  for (const migration of steps) {
    const statements = unstable_splitSqlQuery(migration.sql);
    await db.batch(statements.map((statement) => db.prepare(statement)));
  }
}
