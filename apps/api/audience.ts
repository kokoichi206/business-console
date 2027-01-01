import { z } from "zod";
import {
  dailyAudience,
  type AudienceHistory,
} from "@business-console/contracts/analytics";
import {
  dateKey,
  jstDay,
  jstMidnight,
  shifted,
  type JstDay,
} from "@business-console/contracts/time";
import { audienceDates, saveAudience } from "@business-console/db";
import { access, connection, post } from "./analytics.ts";
import { pageMetrics } from "./pages.ts";
import type { Bindings } from "./app.ts";

const gaDate = z
  .string()
  .regex(/^\d{8}$/)
  .transform((d) => d.slice(0, 4) + "-" + d.slice(4, 6) + "-" + d.slice(6))
  .pipe(jstDay);
const path = z.string();
const siteDims = z.tuple([gaDate]);
const playerDims = z.tuple([gaDate, path]);
const visitDims = z.tuple([
  gaDate,
  z.enum(["new", "returning", "(not set)", ""]),
]);
const unionDims = z.tuple([path]);
const compact = (date: JstDay) => date.replaceAll("-", "");
const exact = (fieldName: string, value: string) => ({
  filter: {
    fieldName,
    stringFilter: { matchType: "EXACT", value, caseSensitive: true },
  },
});

export async function syncAudience(env: Bindings) {
  const fetched = new Date();
  const cfg = connection(env);
  const token = await access(cfg);
  const host = exact("hostName", cfg.host);
  const starts = exact("eventName", "level_start");
  async function query(
    names: string[],
    startDate: JstDay,
    endDate: JstDay,
    filters: object[],
  ) {
    const result = await post(
      "https://analyticsdata.googleapis.com/v1beta/properties/" +
        cfg.property +
        ":runReport",
      JSON.stringify({
        dateRanges: [{ startDate, endDate }],
        dimensions: names.map((name) => ({ name })),
        metrics: [{ name: "activeUsers" }, { name: "totalUsers" }],
        dimensionFilter: { andGroup: { expressions: [host, ...filters] } },
        limit: "100000",
      }),
      token,
    );
    return pageMetrics(result).map(
      ({ dims, metricValues: [active, total] }) => ({
        dims,
        counts: { active, total },
      }),
    );
  }

  // 日付が飛んだ場合も補えるよう、取得対象はホストに実績のある日から選ぶ。
  const site = await query(
    ["date"],
    jstDay.parse("2015-08-14"),
    dateKey(fetched),
    [],
  );
  const saved = new Map(
    (await audienceDates(env.DB, cfg.scope)).map((row) => [
      row.day,
      row.fetched,
    ]),
  );
  const all = new Map(
    site.map(({ dims, counts }) => [siteDims.parse(dims)[0], counts]),
  );
  const dates = [...all.keys()]
    .filter((date) => {
      const last = saved.get(date);
      return !last || last < shifted(jstMidnight(date), 4, "day");
    })
    .sort()
    .reverse()
    .slice(0, 9);
  const end = dates.at(0),
    start = dates.at(-1);
  if (!start || !end) return;
  const selected = {
    filter: { fieldName: "date", inListFilter: { values: dates.map(compact) } },
  };
  const [byVisit, players, games] = await Promise.all([
    query(["date", "newVsReturning"], start, end, [selected]),
    query(["date"], start, end, [starts, selected]),
    query(["date", "pagePath"], start, end, [starts, selected]),
  ]);
  const visits = byVisit.map(({ dims, counts }) => {
    const [date, type] = visitDims.parse(dims);
    return { date, type, counts };
  });
  const playing = new Map(
    players.map(({ dims, counts }) => [siteDims.parse(dims)[0], counts]),
  );
  const played = games.map(({ dims, counts }) => {
    const [date, path] = playerDims.parse(dims);
    return { date, path, counts };
  });
  async function union(date: JstDay, daysAgo: number) {
    const previous = dateKey(shifted(jstMidnight(date), -daysAgo, "day"));
    if (!all.has(previous)) return new Map<string, number>();
    // 7 日前と当日の間に遊んだ人を含めると、両日に遊んだ人数を復元できない。
    const rows = await query(["pagePath"], previous, date, [
      starts,
      {
        filter: {
          fieldName: "date",
          inListFilter: { values: [compact(previous), compact(date)] },
        },
      },
    ]);
    return new Map(
      rows.map(({ dims, counts }) => [unionDims.parse(dims)[0], counts.total]),
    );
  }
  const rows: AudienceHistory = [];
  for (const date of dates) {
    const today = played.filter(
      (r) => r.date === date && r.path.startsWith("/"),
    );
    const [yesterday, weekAgo] = await Promise.all([
      union(date, 1),
      union(date, 7),
    ]);
    const visit = (type: "new" | "returning") =>
      visits.find((v) => v.date === date && v.type === type)?.counts ?? null;
    const payload = dailyAudience.parse({
      site: all.get(date),
      returning: visit("returning"),
      firstSession: visit("new"),
      players: playing.get(date) ?? null,
      games: today.map(({ path, counts }) => ({
        path,
        ...counts,
        unionYesterday: yesterday.get(path) ?? null,
        unionWeekAgo: weekAgo.get(path) ?? null,
      })),
    });
    rows.push({ day: date, fetched, payload });
  }
  await saveAudience(env.DB, cfg.scope, rows);
}
