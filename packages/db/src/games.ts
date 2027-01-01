import type { JstDay } from "@business-console/contracts/time";
import type { D1Database } from "@cloudflare/workers-types";
import { and, desc, eq, gte, isNotNull, lt, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { days, launches, runs } from "./schema.ts";

export async function saveLaunch(
  binding: D1Database,
  scope: string,
  path: string,
  launched: Date | null,
) {
  const db = drizzle(binding);
  if (launched === null)
    await db
      .delete(launches)
      .where(and(eq(launches.scope, scope), eq(launches.path, path)));
  else
    await db
      .insert(launches)
      .values({ scope, path, launched })
      .onConflictDoUpdate({
        target: [launches.scope, launches.path],
        set: { launched },
      });
}
export async function acquireSync(
  binding: D1Database,
  scope: string,
  started: Date,
  expiredBefore: Date,
) {
  const result = await drizzle(binding)
    .insert(runs)
    .values({ scope, started })
    .onConflictDoUpdate({
      target: runs.scope,
      set: { started, finished: null, error: null },
      setWhere: sql`${isNotNull(runs.finished)} OR ${lt(runs.started, expiredBefore)}`,
    })
    .returning({ scope: runs.scope });
  return result.length === 1;
}
export async function finishSync(
  binding: D1Database,
  scope: string,
  started: Date,
  finished: Date,
  error: string | null,
) {
  await drizzle(binding)
    .update(runs)
    .set({ finished, error })
    .where(and(eq(runs.scope, scope), eq(runs.started, started)));
}
export function fetchedDays(binding: D1Database, scope: string) {
  return drizzle(binding)
    .select({ day: days.day, fetched: days.fetched })
    .from(days)
    .where(eq(days.scope, scope))
    .all();
}
export async function saveDay(
  binding: D1Database,
  row: typeof days.$inferInsert,
) {
  const { fetched, payload } = row;
  await drizzle(binding)
    .insert(days)
    .values(row)
    .onConflictDoUpdate({
      target: [days.scope, days.day],
      set: { fetched, payload },
      setWhere: lt(days.fetched, fetched),
    });
}
export async function gameHistory(
  binding: D1Database,
  scope: string,
  since: JstDay,
) {
  const db = drizzle(binding);
  const [history, dates, latest] = await db.batch([
    db
      .select({ day: days.day, fetched: days.fetched, payload: days.payload })
      .from(days)
      .where(and(eq(days.scope, scope), gte(days.day, since)))
      .orderBy(desc(days.day))
      .limit(28),
    db
      .select({ path: launches.path, launched: launches.launched })
      .from(launches)
      .where(eq(launches.scope, scope)),
    db
      .select({
        started: runs.started,
        finished: runs.finished,
        error: runs.error,
      })
      .from(runs)
      .where(eq(runs.scope, scope)),
  ]);
  return { history, launches: dates, last: latest[0] };
}
