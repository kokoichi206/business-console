import { instant, jst, jstDay } from "./time.ts";
import { day, minute } from "./analytics.ts";
import { z } from "zod";
export const siteIds = ["blog", "shop"] as const;
export type SiteId = (typeof siteIds)[number];
export const eventRow = z.tuple([
  jstDay,
  z.string().min(1),
  z.int().nonnegative(),
]);
export const siteReport = z.object({
  id: z.enum(siteIds),
  failed: z.boolean(),
  snapshot: z
    .object({
      fetched: instant,
      rows: z.array(eventRow),
    })
    .nullable(),
});
export type SiteReport = z.infer<typeof siteReport>;
export const siteReports = z.array(siteReport);

export const pageIds = ["games", ...siteIds, "items"] as const;
export type PageId = (typeof pageIds)[number];
export const pageRow = z.tuple([
  z.string().min(1),
  z.string().min(1),
  z.int().nonnegative(),
  z.int().nonnegative(),
  z.enum(["recent", "previous"]),
]);
export type PageRow = z.infer<typeof pageRow>;
export const pageReports = z.array(
  z.object({
    id: z.enum(pageIds),
    attempted: instant.nullable(),
    fetched: instant.nullable(),
    rows: pageRow.array().nullable(),
  }),
);
export type PageReport = z.infer<typeof pageReports>[number];

export const gameInterval = z.enum(["30", "60", "1440"]);
export type GameInterval = z.infer<typeof gameInterval>;
const intervalEnd = instant.refine((date) => date.getTime() > 0);
function atBoundary(end: Date, duration: number) {
  const time = jst(end);
  return time.diff(time.startOf("day")) % duration === 0;
}
export const gameIntervalRequest = z
  .object({
    minutes: gameInterval,
    provisional: z.boolean().optional(),
    current: z.boolean().optional(),
    end: intervalEnd.optional(),
  })
  .refine(
    ({ minutes, end, provisional, current }) =>
      (!current || (provisional && minutes !== "1440" && end === undefined)) &&
      (end === undefined || atBoundary(end, Number(minutes) * minute)),
  );
export type GameIntervalRequest = z.infer<typeof gameIntervalRequest>;
const observedMinutes = z.int().positive().max(59).optional();
const livePeriod = z.object({
  covered: z.int().nonnegative(),
  omitted: z.boolean(),
  pages: z.array(
    z.object({
      path: z.string(),
      views: z.int().nonnegative(),
      peak: z.int().nonnegative(),
    }),
  ),
});
export type LivePeriod = z.infer<typeof livePeriod>;
export const gameIntervalReport = z.object({
  live: z
    .object({ recent: livePeriod, previous: livePeriod.optional() })
    .optional(),
  canOpenCurrent: z.boolean().optional(),
  observedMinutes,
  latestEnd: instant.optional(),
  latest: instant.nullable(),
  end: instant,
  rows: pageRow.array(),
});
export type GameIntervalReport = z.infer<typeof gameIntervalReport>;

export const trendIntervals = gameInterval.or(z.literal("week"));
export type TrendInterval = z.infer<typeof trendIntervals>;
export const trendBins = { "30": 24, "60": 24, "1440": 14, week: 8 };
export function intervalLength(interval: TrendInterval) {
  return interval === "week" ? 7 * day : Number(interval) * minute;
}
export const gameTrendRequest = z
  .object({
    interval: trendIntervals,
    observedMinutes,
    end: intervalEnd,
    event: z.string().min(1),
  })
  .refine(
    ({ interval, end, observedMinutes }) =>
      (observedMinutes === undefined ||
        ((interval === "30" || interval === "60") &&
          observedMinutes < Number(interval))) &&
      atBoundary(end, Math.min(day, intervalLength(interval))),
  );
export type GameTrendRequest = z.infer<typeof gameTrendRequest>;
export const gameTrendHistory = z.array(
  z.array(
    z.tuple([z.string().min(1), z.int().nonnegative(), z.int().nonnegative()]),
  ),
);
export type GameTrendHistory = z.infer<typeof gameTrendHistory>;
