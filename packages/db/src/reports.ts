import type { D1Database } from "@cloudflare/workers-types";
import { and, asc, desc, eq, gte, lt, lte } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { sites, samples } from "./schema.ts";

export async function saveSite(
  binding: D1Database,
  scope: string,
  attempted: number,
  payload: typeof sites.$inferSelect.payload,
) {
  const latest =
    payload === null
      ? { attempted }
      : { attempted, fetched: attempted, payload };
  await drizzle(binding)
    .insert(sites)
    .values({ scope, ...latest })
    .onConflictDoUpdate({
      target: sites.scope,
      set: latest,
      setWhere:
        payload === null
          ? lt(sites.attempted, attempted)
          : lte(sites.attempted, attempted),
    });
}
export function siteByScope(binding: D1Database, scope: string) {
  return drizzle(binding)
    .select({
      attempted: sites.attempted,
      fetched: sites.fetched,
      payload: sites.payload,
    })
    .from(sites)
    .where(eq(sites.scope, scope))
    .get();
}
export type SampleKind = typeof samples.$inferSelect.kind;
export async function storeSample(
  binding: D1Database,
  row: typeof samples.$inferSelect,
  expireBefore: number,
) {
  const db = drizzle(binding);
  await db.batch([
    db.insert(samples).values(row).onConflictDoNothing(),
    db
      .delete(samples)
      .where(
        and(
          eq(samples.scope, row.scope),
          eq(samples.kind, row.kind),
          lt(samples.observed, expireBefore),
        ),
      ),
  ]);
}
export function recentSample(
  binding: D1Database,
  scope: string,
  kind: SampleKind,
  since: number,
) {
  return drizzle(binding)
    .select({ observed: samples.observed, payload: samples.payload })
    .from(samples)
    .where(
      and(
        eq(samples.scope, scope),
        eq(samples.kind, kind),
        gte(samples.observed, since),
      ),
    )
    .orderBy(desc(samples.observed))
    .limit(1)
    .get();
}

export function gameMinuteSamples(
  binding: D1Database,
  scope: string,
  start: number,
  end: number,
) {
  return drizzle(binding)
    .select({ observed: samples.observed, payload: samples.payload })
    .from(samples)
    .where(
      and(
        eq(samples.scope, "game-minutes:" + scope),
        eq(samples.kind, "live"),
        gte(samples.observed, start),
        lt(samples.observed, end),
      ),
    )
    .orderBy(asc(samples.observed))
    .all();
}
