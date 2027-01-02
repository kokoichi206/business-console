import type { D1Database } from "@cloudflare/workers-types";
import { and, desc, eq, lte, gte, or, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import {
  publication,
  manualRecord,
  sample,
  type Sample,
} from "@business-console/contracts/social";
import {
  socialAccounts as accounts,
  socialPosts as posts,
  manualObservations as manual,
  socialSamples as samples,
} from "./schema.ts";
export type SocialAccount = typeof accounts.$inferSelect;
export type SocialPost = typeof posts.$inferSelect;
export function socialAccount(db: D1Database, account: string) {
  return drizzle(db)
    .select()
    .from(accounts)
    .where(eq(accounts.account, account))
    .get();
}
export function connections(db: D1Database, publisher: boolean) {
  const { account, name, expires, publish, collect, xCredential } = accounts;
  return drizzle(db)
    .select({
      account,
      name,
      expires,
      publish,
      collect,
      connected: sql<boolean>`${xCredential} is not null`.mapWith(Boolean),
    })
    .from(accounts)
    .where(publisher ? eq(publish, true) : undefined)
    .orderBy(account);
}
export function bindSocial(db: D1Database, row: typeof accounts.$inferInsert) {
  const { credential, expires, name, organization, channel, user } = row;
  return drizzle(db)
    .insert(accounts)
    .values(row)
    .onConflictDoUpdate({
      target: accounts.account,
      set: { credential, expires, name },
      setWhere: sql`${accounts.channel}=${channel} and ${accounts.user}=${user} and ${accounts.organization}=${organization}`,
    })
    .returning({ account: accounts.account })
    .get();
}
export function configureSocial(
  db: D1Database,
  account: string,
  settings: Partial<Pick<SocialAccount, "publish" | "collect" | "xCredential">>,
) {
  return drizzle(db)
    .update(accounts)
    .set(settings)
    .where(eq(accounts.account, account));
}
export function findSocial(
  db: D1Database,
  key: Pick<SocialPost, "account" | "external_key">,
) {
  return drizzle(db)
    .select()
    .from(posts)
    .where(
      and(
        eq(posts.account, key.account),
        eq(posts.external_key, key.external_key),
      ),
    )
    .get();
}
export function reserveSocial(db: D1Database, row: typeof posts.$inferInsert) {
  return drizzle(db)
    .insert(posts)
    .values(row)
    .onConflictDoNothing()
    .returning()
    .get();
}
export function changeSocial(
  db: D1Database,
  row: SocialPost,
  update: Partial<
    Pick<
      SocialPost,
      | "status"
      | "scheduled"
      | "bufferId"
      | "post_id"
      | "published"
      | "text"
      | "next"
      | "failures"
    >
  >,
  observation?: Sample,
) {
  const store = drizzle(db);
  const change = store
    .update(posts)
    .set(update)
    .where(
      and(
        eq(posts.id, row.id),
        eq(posts.status, row.status),
        sql`${posts.next} is ${row.next}`,
      ),
    )
    .returning();
  if (!observation) return change.get();
  return store
    .batch([
      change,
      store.insert(samples).values({ id: row.id, ...observation }),
    ])
    .then(([items]) => items[0]);
}
export function dueSocial(db: D1Database, now: number) {
  return drizzle(db)
    .select({ post: posts, account: accounts })
    .from(posts)
    .innerJoin(accounts, eq(accounts.account, posts.account))
    .where(
      and(
        lte(posts.next, now),
        or(
          eq(accounts.collect, true),
          eq(posts.status, "scheduled"),
          eq(posts.status, "submitting"),
          eq(posts.status, "canceling"),
        ),
      ),
    )
    .orderBy(posts.next)
    .limit(8);
}
export async function socialDetail(db: D1Database, row: SocialPost) {
  const values = await drizzle(db)
    .select()
    .from(samples)
    .where(eq(samples.id, row.id))
    .orderBy(samples.at);
  const history = values.map((s) => sample.parse(s));
  return {
    post: publication.parse({ ...row, latest: history.at(-1) ?? null }),
    samples: history,
  };
}
export async function socialList(
  db: D1Database,
  account: string,
  offset: number,
) {
  const rows = await drizzle(db)
    .select({ post: posts, latest: samples })
    .from(posts)
    .leftJoin(
      samples,
      and(
        eq(samples.id, posts.id),
        eq(
          samples.at,
          sql`(select max(s.at) from social_samples s where s.id=${posts.id})`,
        ),
      ),
    )
    .where(eq(posts.account, account))
    .orderBy(desc(posts.created), posts.id)
    .limit(50)
    .offset(offset);
  return rows.map(({ post, latest }) => publication.parse({ ...post, latest }));
}
export function socialUsage(db: D1Database, month: number) {
  return drizzle(db)
    .select({ used: sql<number>`count(*)` })
    .from(samples)
    .where(gte(samples.at, month))
    .get();
}

// 同じ更新トークンの並行使用と、再連携後に古い認証情報が復活するのを防ぐ。
export function replaceXCredential(
  db: D1Database,
  account: string,
  expected: string,
  credential: string,
) {
  return drizzle(db)
    .update(accounts)
    .set({ xCredential: credential })
    .where(
      and(eq(accounts.account, account), eq(accounts.xCredential, expected)),
    )
    .returning({ account: accounts.account })
    .get();
}

export async function manualHistory(db: D1Database, account: string) {
  const rows = await drizzle(db)
    .select()
    .from(manual)
    .where(eq(manual.account, account))
    .orderBy(desc(manual.published), manual.at, manual.source);
  return rows.map((row) => {
    const values: unknown = JSON.parse(row.valuesJson);
    return manualRecord.parse({ ...row, values });
  });
}

export type ArchiveBatchRow = {
  localId: number;
  account: string;
  post_id: string;
  at: number;
  published: number;
  source: string;
  resolution: string;
  cells: string | null;
  body: string | null;
  url: string | null;
  imported: number;
};
export async function pendingHistory(db: D1Database, kind: "api" | "manual") {
  const store = drizzle(db);
  if (kind === "manual")
    return store.all<ArchiveBatchRow>(
      sql`select rowid as localId,account,post_id,at,published,source,resolution,valuesJson as cells,title as body,'https://x.com/i/status/' || post_id as url,imported from social_manual where exported is null order by rowid limit 200`,
    );
  return store.all<ArchiveBatchRow>(
    sql`select s.rowid as localId,p.account,p.post_id,s.at,p.published,'x_api' as source,'instant' as resolution,s.metrics as cells,p.text as body,p.url,s.at as imported from social_samples s join social_posts p on p.id=s.id where s.exported is null and p.post_id is not null and p.published is not null order by s.rowid limit 200`,
  );
}
export async function markHistory(
  db: D1Database,
  kind: "api" | "manual",
  batch: ArchiveBatchRow[],
) {
  const ids = JSON.stringify(batch.map((r) => r.localId));
  const table = kind === "manual" ? manual : samples;
  await drizzle(db)
    .update(table)
    .set({ exported: Date.now() })
    .where(sql`rowid in (select value from json_each(${ids}))`);
}
