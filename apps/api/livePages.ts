import { z } from "zod";
import { gameMinuteSamples } from "@business-console/db";
import { minute } from "@business-console/contracts/analytics";
import { dateKey, shifted } from "@business-console/contracts/time";
import { pageMetrics } from "./pages.ts";
import {
  fetchGameMinutes,
  titleMinute,
  type TitleMinute,
} from "./gameMinutes.ts";
import { connection, post } from "./analytics.ts";
import type { Bindings } from "./app.ts";

const stored = z.array(z.array(titleMinute)).length(29);

export function titlePaths(rows: string[][], host: string) {
  const paths = new Map<string, string | null>();
  for (const dims of rows) {
    const [domain, path, title] = z
      .tuple([z.string(), z.string(), z.string()])
      .parse(dims);
    if (!title || title === "(not set)") continue;
    if (
      domain !== host ||
      !path.startsWith("/") ||
      (paths.has(title) && paths.get(title) !== path)
    )
      paths.set(title, null);
    else paths.set(title, path);
  }
  return paths;
}

export function minuteIndex(
  samples: { observed: Date; bins: TitleMinute[][] }[],
) {
  const byTime = new Map<number, TitleMinute[]>();
  // 同じ分を後から取り直した場合、消えた行も含めてその分を置き換える。
  for (const { observed, bins } of samples) {
    const end = Math.floor(observed.getTime() / minute) * minute;
    bins.forEach((rows, i) =>
      byTime.set(end - (bins.length - i) * minute, rows),
    );
  }
  return byTime;
}

export function summarizePages(
  index: Map<number, TitleMinute[]>,
  paths: Map<string, string | null>,
  start: Date,
  stop: Date,
) {
  const totals = new Map<string, { views: number; peak: number }>();
  let covered = 0;
  let omitted = false;
  for (let at = start.getTime(); at < stop.getTime(); at += minute) {
    const rows = index.get(at);
    if (!rows) continue;
    covered++;
    for (const [title, views, active] of rows) {
      const path = paths.get(title);
      if (!path) {
        omitted = true;
        continue;
      }
      const total = totals.get(path) ?? { views: 0, peak: 0 };
      total.views += views;
      // 同じ人が別の分や別タイトルにも現れるため人数は加算しない。
      total.peak = Math.max(total.peak, active);
      totals.set(path, total);
    }
  }
  return {
    covered,
    omitted,
    pages: [...totals].map(([path, values]) => ({ path, ...values })),
  };
}

export async function livePages(
  env: Bindings,
  token: string,
  now: Date,
  start: Date,
  end: Date,
) {
  const cfg = connection(env);
  const [mapping, storedRows, fresh] = await Promise.all([
    post(
      "https://analyticsdata.googleapis.com/v1beta/properties/" +
        cfg.property +
        ":runReport",
      JSON.stringify({
        dateRanges: [
          {
            startDate: dateKey(shifted(now, -7, "day")),
            endDate: dateKey(now),
          },
        ],
        dimensions: ["hostName", "pagePath", "pageTitle"].map((name) => ({
          name,
        })),
        metrics: [{ name: "screenPageViews" }, { name: "activeUsers" }],
        limit: "10000",
      }),
      token,
    ),
    gameMinuteSamples(env.DB, cfg.scope, start, shifted(end, 29, "minute")),
    end > shifted(now, -29, "minute")
      ? fetchGameMinutes(cfg, token)
      : undefined,
  ]);
  const paths = titlePaths(
    pageMetrics(mapping).map((r) => r.dims),
    cfg.host,
  );
  const samples = storedRows.map(({ payload, observed }) => {
    if (payload === null) throw Error("Missing game minutes");
    const raw: unknown = JSON.parse(payload);
    return { observed, bins: stored.parse(raw) };
  });
  if (fresh) samples.push(fresh);
  const index = minuteIndex(samples);
  return (from: Date, to: Date) => summarizePages(index, paths, from, to);
}
