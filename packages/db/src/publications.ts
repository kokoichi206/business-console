import type { D1Database } from "@cloudflare/workers-types";
import { and, asc, desc, eq, max, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import {
  records,
  type Publication,
} from "@business-console/contracts/publications";
import { publications as p, observations as o } from "./schema.ts";

export async function importPublications(
  binding: D1Database,
  posts: Publication[],
) {
  const json = JSON.stringify(posts);
  // 大量の観測値を 1 変数にまとめ、親子の更新を同じ D1 バッチで確定する。
  await binding.batch([
    binding
      .prepare(
        `INSERT INTO publications(channel,id,target,published,url)
 SELECT value->>'channel',value->>'id',value->>'target',value->>'published',value->>'url' FROM json_each(?) WHERE true
 ON CONFLICT(channel,id) DO UPDATE SET target=excluded.target,published=excluded.published,url=excluded.url`,
      )
      .bind(json),
    binding
      .prepare(
        `INSERT INTO observations(channel,id,name,at,value,unit)
 SELECT p.value->>'channel',p.value->>'id',m.value->>'name',m.value->>'at',m.value->>'value',m.value->>'unit'
 FROM json_each(?) p, json_each(p.value,'$.metrics') m WHERE true
 ON CONFLICT(channel,id,name,at,unit) DO UPDATE SET value=excluded.value`,
      )
      .bind(json),
  ]);
}
export async function listPublications(binding: D1Database) {
  const db = drizzle(binding);
  const metrics = db
    .select({
      values: sql`json_group_array(json_object('name',${o.name},'at',${o.at},'value',${o.value},'unit',${o.unit}) ORDER BY ${o.at} DESC)`,
    })
    .from(o)
    .where(and(eq(o.channel, p.channel), eq(o.id, p.id)));
  const rows = await db
    .select({
      channel: p.channel,
      id: p.id,
      target: p.target,
      published: p.published,
      url: p.url,
      metrics: sql`(${metrics})`.mapWith((json: string): unknown =>
        JSON.parse(json),
      ),
    })
    .from(p)
    .orderBy(desc(p.published));
  return records.parse(rows);
}
export function targets(binding: D1Database) {
  return drizzle(binding)
    .selectDistinct({ channel: p.channel, target: p.target })
    .from(p)
    .orderBy(asc(p.channel), asc(p.target))
    .all();
}
export function metricsFor(
  binding: D1Database,
  channel: string,
  target: string,
) {
  return drizzle(binding)
    .select({
      id: p.id,
      published: p.published,
      name: o.name,
      at: o.at,
      value: o.value,
      unit: o.unit,
    })
    .from(p)
    .innerJoin(o, and(eq(p.channel, o.channel), eq(p.id, o.id)))
    .where(and(eq(p.channel, channel), eq(p.target, target)))
    .orderBy(desc(o.at))
    .limit(100)
    .all();
}
export async function latestObservation(binding: D1Database) {
  const row = await drizzle(binding)
    .select({ latest: max(o.at) })
    .from(o)
    .get();
  return row?.latest ?? null;
}
