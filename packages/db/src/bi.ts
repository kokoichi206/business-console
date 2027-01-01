import {
  definition,
  points,
  type Card,
  type Definition,
  type Points,
} from "@business-console/contracts/bi";
import type { D1Database } from "@cloudflare/workers-types";
import { drizzle } from "drizzle-orm/d1";
import { and, eq, desc, lt, isNull, or, sql } from "drizzle-orm";
import { biQueries as q, biRuns as runs } from "./schema.ts";
const timeout = 300000;
export async function boards(db: D1Database): Promise<Card[]> {
  const rows = await drizzle(db)
    .select()
    .from(q)
    .orderBy(sql`rowid`);
  return rows.map(({ lease, definition: spec, result, ...row }) => ({
    ...row,
    definition: definition.parse(JSON.parse(spec)),
    result: result === null ? null : points.parse(JSON.parse(result)),
    running: !!lease && Number(row.attempted) > Date.now() - timeout,
  }));
}
export async function saveQuery(
  db: D1Database,
  def: Definition,
  previous?: { id: string; revision: string },
) {
  const store = drizzle(db);
  const id = previous?.id ?? crypto.randomUUID();
  const values = {
    id,
    revision: crypto.randomUUID(),
    definition: JSON.stringify(def),
  };
  if (!previous) {
    await store.insert(q).values(values);
    return values;
  }
  const updated = await store
    .update(q)
    .set({
      ...values,
      result: null,
      updated: null,
      through: null,
      attempted: null,
      lease: null,
      failure: null,
    })
    .where(and(eq(q.id, id), eq(q.revision, previous.revision)))
    .returning({ id: q.id });
  return updated.length ? values : null;
}
export async function deleteQuery(
  db: D1Database,
  id: string,
  revision: string,
) {
  return (
    (
      await drizzle(db)
        .delete(q)
        .where(and(eq(q.id, id), eq(q.revision, revision)))
        .returning({ id: q.id })
    ).length > 0
  );
}
export function biHistory(db: D1Database, id: string) {
  return drizzle(db)
    .select()
    .from(runs)
    .where(eq(runs.queryId, id))
    .orderBy(desc(runs.started))
    .limit(30);
}
export async function beginQuery(
  db: D1Database,
  id: string,
  revision: string,
  started: number,
  dueBefore?: number,
) {
  const lease = crypto.randomUUID();
  const [claimed] = await drizzle(db)
    .update(q)
    .set({ lease, attempted: started })
    .where(
      and(
        eq(q.id, id),
        eq(q.revision, revision),
        or(isNull(q.lease), lt(q.attempted, started - timeout)),
        dueBefore === undefined
          ? undefined
          : or(isNull(q.attempted), sql`${q.attempted} <= ${dueBefore}`),
      ),
    )
    .returning({ spec: q.definition });
  return claimed
    ? { id, lease, started, spec: definition.parse(JSON.parse(claimed.spec)) }
    : null;
}
export async function finishQuery(
  db: D1Database,
  run: { id: string; lease: string; started: number },
  outcome:
    | { failure: string }
    | { data: Points; through: string | null; bytes: number },
) {
  const store = drizzle(db),
    finished = Date.now();
  const failure = "failure" in outcome ? outcome.failure : null;
  const count = "data" in outcome ? outcome.data.length : null;
  const bytes = "bytes" in outcome ? outcome.bytes : null;
  const success =
    "data" in outcome
      ? {
          result: JSON.stringify(outcome.data),
          updated: finished,
          through: outcome.through,
        }
      : {};
  const owned = and(eq(q.id, run.id), eq(q.lease, run.lease));
  await store.batch([
    store
      .insert(runs)
      .select(
        sql`SELECT ${run.lease},id,${run.started},${finished},${failure},${count},${bytes} FROM bi_queries WHERE ${owned}`,
      ),
    store
      .update(q)
      .set({ ...success, lease: null, failure })
      .where(owned),
    store
      .delete(runs)
      .where(
        and(
          eq(runs.queryId, run.id),
          lt(runs.finished, finished - 30 * 86400000),
        ),
      ),
  ]);
}
