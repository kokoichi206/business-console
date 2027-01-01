import type { D1Database } from "@cloudflare/workers-types";
import { desc, eq, lt, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import {
  dailyAudience,
  type AudienceHistory,
} from "@business-console/contracts/analytics";
import { audienceDays as table } from "./schema.ts";

export async function saveAudience(
  binding: D1Database,
  scope: string,
  rows: AudienceHistory,
) {
  await drizzle(binding)
    .insert(table)
    .values(rows.map((row) => ({ ...row, scope })))
    .onConflictDoUpdate({
      target: [table.scope, table.day],
      set: { fetched: sql`excluded.fetched`, payload: sql`excluded.payload` },
      setWhere: lt(table.fetched, sql`excluded.fetched`),
    });
}

export function audienceDates(binding: D1Database, scope: string) {
  return drizzle(binding)
    .select({ day: table.day, fetched: table.fetched })
    .from(table)
    .where(eq(table.scope, scope))
    .all();
}

export async function readAudience(binding: D1Database, scope: string) {
  const latest = await drizzle(binding)
    .select({
      day: table.day,
      fetched: table.fetched,
      payload: table.payload,
    })
    .from(table)
    .where(eq(table.scope, scope))
    .orderBy(desc(table.day))
    .limit(28 + 7);
  return latest.reverse().map(({ day, fetched, payload }) => ({
    day,
    fetched,
    payload: dailyAudience.parse(payload),
  }));
}
