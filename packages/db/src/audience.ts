import type { D1Database } from "@cloudflare/workers-types";
import { and, eq, gte, lt, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import {
  audienceHistory,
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

export async function readAudience(
  binding: D1Database,
  scope: string,
  since: string,
) {
  return audienceHistory.parse(
    await drizzle(binding)
      .select({
        day: table.day,
        fetched: table.fetched,
        payload: table.payload,
      })
      .from(table)
      .where(and(eq(table.scope, scope), gte(table.day, since)))
      .orderBy(table.day),
  );
}
