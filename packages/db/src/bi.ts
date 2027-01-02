import {
  definition,
  tags as tagNames,
  sameQuery,
  pageSize,
  type BoardPage,
  type CardFilter,
  type Versions,
  points,
  type Card,
  type Definition,
  type Points,
} from "@business-console/contracts/bi";
import type { D1Database } from "@cloudflare/workers-types";
import { drizzle } from "drizzle-orm/d1";
import {
  and,
  eq,
  getTableColumns,
  inArray,
  desc,
  lt,
  isNull,
  or,
  sql,
} from "drizzle-orm";
import {
  biQueries as q,
  biRuns as runs,
  biQueryTags as links,
} from "./schema.ts";
const timeout = 300000;
export function dueQueries(db: D1Database, now: number) {
  const frequency = sql<number>`json_extract(${q.definition}, '$.frequency')`;
  const before = sql<number>`${now + 30000} - 60000 * CASE WHEN ${q.failure} IS NULL THEN ${frequency} ELSE min(60,${frequency}) END`;
  return drizzle(db)
    .select({ id: q.id, revision: q.revision, before })
    .from(q)
    .where(
      and(
        sql`${frequency} > 0`,
        or(isNull(q.attempted), sql`${q.attempted} <= ${before}`),
      ),
    );
}
const category = sql<string>`json_extract(${q.definition},'$.board')`;
const source = sql<string>`json_extract(${q.definition},'$.source')`;
const stream = sql`${source}='stream'`;
const order = [desc(stream), sql`rowid`];
const provider = sql<string>`CASE WHEN ${source} IN ('traffic','html') THEN 'Cloudflare' ELSE 'GA4' END`;
const fields = {
  ...getTableColumns(q),
  tags: sql<string>`(SELECT json_group_array(tag ORDER BY rowid) FROM bi_query_tags WHERE queryId=bi_queries.id)`,
};
function parseCard({
  lease,
  definition: spec,
  result,
  tags,
  ...row
}: typeof q.$inferSelect & { tags: string }): Card {
  return {
    ...row,
    tags: tagNames.parse(JSON.parse(tags)),
    definition: definition.parse(JSON.parse(spec)),
    result: result === null ? null : points.parse(JSON.parse(result)),
    running: !!lease && Number(row.attempted) > Date.now() - timeout,
  };
}
export async function boardPage(
  db: D1Database,
  filter: CardFilter,
): Promise<BoardPage> {
  const store = drizzle(db);
  const scope = filter.board ? eq(category, filter.board) : undefined;
  const matches = and(
    scope,
    ...filter.tags.map((tag) => {
      const assigned = inArray(
        q.id,
        store
          .select({ id: links.queryId })
          .from(links)
          .where(eq(links.tag, tag)),
      );
      if (tag === "速報") return or(stream, assigned);
      if (tag === "GA4" || tag === "Cloudflare")
        return or(eq(provider, tag), assigned);
      return assigned;
    }),
  );
  const visible = and(
    matches,
    filter.include ? undefined : sql`NOT (${stream})`,
  );
  const ids = store
    .select({ id: q.id })
    .from(q)
    .where(visible)
    .orderBy(...order)
    .limit(pageSize)
    .offset(filter.offset);
  const [rows, counts, categories, labels, sources] = await store.batch([
    store
      .select(fields)
      .from(q)
      .where(inArray(q.id, ids))
      .orderBy(...order),
    store
      .select({ live: sql<number>`${stream}`, n: sql<number>`count(*)` })
      .from(q)
      .where(matches)
      .groupBy(stream),
    store.selectDistinct({ name: category }).from(q),
    store
      .selectDistinct({ tag: links.tag })
      .from(links)
      .innerJoin(q, eq(q.id, links.queryId))
      .where(scope),
    store
      .selectDistinct({ provider, live: sql<number>`${stream}` })
      .from(q)
      .where(scope),
  ]);
  const total = counts.reduce(
    (n, r) => n + (filter.include || !r.live ? r.n : 0),
    0,
  );
  return {
    cards: rows.map(parseCard),
    total,
    hasStream: counts.some((r) => r.live === 1),
    categories: categories.map((c) => c.name),
    tags: labels.map((x) => x.tag),
    autoTags: [
      ...new Set([
        ...sources.flatMap((x) =>
          x.live ? [x.provider, "速報"] : [x.provider],
        ),
      ]),
    ],
  };
}
export async function streamChanges(db: D1Database, seen: Versions) {
  const store = drizzle(db);
  const state = await store
    .select({
      id: q.id,
      revision: q.revision,
      updated: q.updated,
      attempted: q.attempted,
      failure: q.failure,
      lease: q.lease,
    })
    .from(q)
    .where(
      and(
        inArray(
          q.id,
          seen.map((v) => v.id),
        ),
        stream,
      ),
    );
  const changed: string[] = [];
  for (const old of seen) {
    const now = state.find((s) => s.id === old.id);
    if (!now || now.revision !== old.revision) return null;
    const running = !!now.lease && Number(now.attempted) > Date.now() - timeout;
    if (
      now.updated !== old.updated ||
      now.attempted !== old.attempted ||
      now.failure !== old.failure ||
      running !== old.running
    )
      changed.push(now.id);
  }
  if (!changed.length) return [];
  const rows = await store.select(fields).from(q).where(inArray(q.id, changed));
  if (
    rows.length !== changed.length ||
    rows.some(
      (r) => !seen.some((s) => s.id === r.id && s.revision === r.revision),
    )
  )
    return null;
  return rows.map(parseCard);
}
export async function saveQuery(
  db: D1Database,
  def: Definition,
  previous?: { id: string; revision: string },
  tags?: string[],
) {
  const store = drizzle(db);
  const id = previous?.id ?? crypto.randomUUID();
  const values = {
    id,
    revision: crypto.randomUUID(),
    definition: JSON.stringify(def),
  };
  const current = previous
    ? and(eq(q.id, id), eq(q.revision, previous.revision))
    : undefined;
  let needsRun = true;
  if (previous) {
    const prior = await store
      .select({ spec: q.definition })
      .from(q)
      .where(current)
      .get();
    if (!prior) return null;
    needsRun = !sameQuery(definition.parse(JSON.parse(prior.spec)), def);
  }
  const write = previous
    ? store
        .update(q)
        .set(
          needsRun
            ? {
                ...values,
                result: null,
                updated: null,
                through: null,
                attempted: null,
                lease: null,
                failure: null,
              }
            : values,
        )
        .where(current)
        .returning({ id: q.id })
    : store.insert(q).values(values).returning({ id: q.id });
  // 保存先が複数ページにわたる場合も、結果を読み出さずに表示位置を決める。
  const ranked = store
    .select({
      id: q.id,
      revision: q.revision,
      position:
        sql<number>`row_number() OVER (ORDER BY ${sql.join(order, sql`, `)}) - 1`.as(
          "position",
        ),
    })
    .from(q)
    .where(eq(category, def.board))
    .as("ranked");
  const position = store
    .select({ position: ranked.position })
    .from(ranked)
    .where(and(eq(ranked.id, id), eq(ranked.revision, values.revision)));
  // 版の競合で更新が 0 件なら、同じバッチ内のタグの入れ替えも行わない。
  const owned = sql`EXISTS (SELECT 1 FROM bi_queries WHERE id=${id} AND revision=${values.revision})`;
  const [, [saved]] =
    tags === undefined
      ? await store.batch([write, position])
      : await store.batch([
          write,
          position,
          store.delete(links).where(and(eq(links.queryId, id), owned)),
          store
            .insert(links)
            .select(
              sql`SELECT ${id},value FROM json_each(${JSON.stringify(tags)}) WHERE ${owned}`,
            ),
        ]);
  return saved
    ? {
        id,
        revision: values.revision,
        needsRun,
        offset: Math.floor(saved.position / pageSize) * pageSize,
      }
    : null;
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
