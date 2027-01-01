import { z } from "zod";
import { siteByScope } from "@business-console/db";
import { pageRow } from "@business-console/contracts/site-events";
import { hour, minute } from "@business-console/contracts/analytics";
import { connection } from "./analytics.ts";
import { pageScope } from "./pages.ts";
import type { Bindings } from "./app.ts";
import type { sample } from "./monitor.ts";

const previous = z.object({
  version: z.literal(1),
  observed: z.int(),
  active5: z.record(z.string(), z.int().nonnegative()),
});
export function weeklyStarts(raw: unknown) {
  return Object.fromEntries(
    pageRow
      .array()
      .parse(raw)
      .filter(
        ([, event, , , period]) =>
          event === "level_start" && period === "recent",
      )
      .map(([path, , , users]) => [path, users]),
  );
}
export function previousWindow(value: unknown, now: Date) {
  const last = previous.safeParse(value);
  if (!last.success) return null;
  if (last.data.observed >= now.getTime()) throw Error("Outdated sample");
  // 取得に失敗した回をまたぐときは、離れた 5 分間を比較しない。
  return Math.floor(now.getTime() / minute) -
    Math.floor(last.data.observed / minute) ===
    5
    ? last.data.active5
    : null;
}
export async function publishPopularity(
  env: Bindings,
  { now, summary, short }: NonNullable<Awaited<ReturnType<typeof sample>>>,
) {
  const key = "popularity.json";
  const [pages, prior] = await Promise.all([
    siteByScope(env.DB, pageScope("games", connection(env))),
    env.POPULARITY.get(key),
  ]);
  if (!pages?.fetched || now.getTime() - pages.fetched.getTime() > 2 * hour)
    throw Error("Missing weekly page report");
  let priorValue: unknown = null;
  if (prior) {
    try {
      const json: unknown = await prior.json();
      priorValue = json;
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
      console.warn("Invalid previous popularity JSON");
    }
  }
  const record = {
    version: 1,
    observed: now.getTime(),
    active5: short,
    previous5: previousWindow(priorValue, now),
    active30: Object.fromEntries(
      summary.byTitle.map((row) => [row.title, row.activeUsers]),
    ),
    weeklyFetched: pages.fetched.getTime(),
    weeklyStarts: weeklyStarts(pages.payload),
  };
  const saved = await env.POPULARITY.put(key, JSON.stringify(record), {
    onlyIf: prior ? { etagMatches: prior.etag } : { etagDoesNotMatch: "*" },
    httpMetadata: { contentType: "application/json" },
  });
  if (!saved) throw Error("Concurrent popularity update");
}
