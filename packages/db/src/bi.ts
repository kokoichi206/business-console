import {
  definition,
  tags as tagNames,
  sameQuery,
  pageSize,
  type BoardPage,
  type CardFilter,
  type Versions,
  chartResult,
  type Card,
  type Definition,
  type ChartResult,
} from "@business-console/contracts/bi";
import { jst } from "@business-console/contracts/time";
import type { D1Database } from "@cloudflare/workers-types";
import { drizzle } from "drizzle-orm/d1";
import {
  and,
  eq,
  getTableColumns,
  inArray,
  desc,
  gte,
  lt,
  isNull,
  or,
  sql,
} from "drizzle-orm";
import {
  socialSamples as samples,
  biQueries as q,
  biRuns as runs,
  biQueryTags as links,
} from "./schema.ts";
const timeout = 300000;
// 候補の抽出後に停止時刻をまたぐ場合があるので実行権の取得時にも判定する。
function outsidePause(now: number) {
  const start = sql`json_extract(${q.definition},'$.pause.start')`;
  const end = sql`json_extract(${q.definition},'$.pause.end')`;
  const clock = jst(new Date(now)).format("HH:mm");
  const time = sql`(CASE WHEN json_extract(${q.definition},'$.pause.cycle')='hour' THEN ${clock.slice(3)} ELSE ${clock} END)`;
  return sql`CASE
    WHEN ${start} IS NULL THEN 1
    WHEN ${start} < ${end} THEN ${time} < ${start} OR ${time} >= ${end}
    ELSE ${time} >= ${end} AND ${time} < ${start}
  END`;
}
export function dueQueries(db: D1Database, now: number) {
  const frequency = sql<number>`json_extract(${q.definition}, '$.frequency')`;
  const before = sql<number>`${now + 30000} - 60000 * CASE WHEN ${q.failure} IS NULL THEN ${frequency} ELSE min(60,${frequency}) END`;
  return drizzle(db)
    .select({ id: q.id, revision: q.revision, before })
    .from(q)
    .where(
      and(
        sql`${frequency} > 0`,
        outsidePause(now),
        or(isNull(q.attempted), sql`${q.attempted} <= ${before}`),
      ),
    );
}
const category = sql<string>`json_extract(${q.definition},'$.board')`;
const source = sql<string>`json_extract(${q.definition},'$.source')`;
const stream = sql`${source}='stream'`;
const order = [desc(stream), sql`rowid`];
function inTab(store: ReturnType<typeof drizzle>, tag: string) {
  return or(
    eq(category, tag),
    inArray(
      q.id,
      store.select({ id: links.queryId }).from(links).where(eq(links.tag, tag)),
    ),
  );
}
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
    result: result === null ? null : chartResult.parse(JSON.parse(result)),
    running: !!lease && Number(row.attempted) > Date.now() - timeout,
  };
}
export async function boardPage(
  db: D1Database,
  filter: CardFilter,
): Promise<BoardPage> {
  const store = drizzle(db);
  const matches = filter.board ? inTab(store, filter.board) : undefined;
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
  const [rows, counts, categories, labels] = await store.batch([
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
    store.selectDistinct({ tag: links.tag }).from(links),
  ]);
  const total = counts.reduce(
    (n, r) => n + (filter.include || !r.live ? r.n : 0),
    0,
  );
  return {
    cards: rows.map(parseCard),
    total,
    hasStream: counts.some((r) => r.live === 1),
    tags: [
      ...new Set([
        ...categories.map((r) => r.name),
        ...labels.map((x) => x.tag),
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
    .where(inTab(store, def.board))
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
          : and(
              outsidePause(started),
              or(isNull(q.attempted), sql`${q.attempted} <= ${dueBefore}`),
            ),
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
    | { data: ChartResult; through: string | null; bytes: number },
) {
  const store = drizzle(db),
    finished = Date.now();
  const failure = "failure" in outcome ? outcome.failure : null;
  const count =
    "data" in outcome
      ? Array.isArray(outcome.data)
        ? outcome.data.length
        : outcome.data.rows.length
      : null;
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

// 入力された SQL は D1 に渡さず、投稿と観測値だけを独立した SQLite に渡す。
export async function publicationSnapshot(db: D1Database) {
  const store = drizzle(db);
  const [posts, history] = await store.batch([
    store.all(sql`SELECT p.id,p.account,p.external_key,p.post_id,p.published,p.text,p.url,p.status,
    (SELECT s.metrics FROM social_samples s WHERE s.id=p.id AND s.metrics IS NOT NULL ORDER BY s.at DESC LIMIT 1) metrics
    FROM social_posts p WHERE p.published IS NOT NULL LIMIT 5001`),
    store
      .select({
        id: samples.id,
        at: samples.at,
        metrics: sql<string | null>`${samples.metrics}`,
      })
      .from(samples)
      .where(gte(samples.at, Date.now() - 30 * 86400000))
      .limit(30001),
  ]);
  if (posts.length > 5000 || history.length > 30000)
    throw Error("投稿実績の読み込み上限を超えました。");
  return { posts, samples: history };
}
