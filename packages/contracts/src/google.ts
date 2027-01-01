import {
  calendarDay,
  addCalendarDays,
  instant,
  utcTimestamp,
  type CalendarDay,
} from "./time.ts";
import { z } from "zod";

export const service = z.enum(["youtube", "adsense"]);
export type Service = z.infer<typeof service>;
export const accountKey = z.object({ service, id: z.string().min(1) });
export type AccountKey = z.infer<typeof accountKey>;
export const account = accountKey.extend({
  name: z.string(),
  zone: z.string(),
});
export type Account = z.infer<typeof account>;
const count = z.int().nonnegative();
const range = { start: calendarDay, end: calendarDay };
export const videoId = z.string().regex(/^[\w-]{11}$/);
export const videoStats = z.object({
  id: videoId,
  format: z.string(),
  views: count,
  engaged: count,
  seconds: z.number().nonnegative(),
  percentage: z.number().nonnegative(),
  likes: z.int(),
  comments: count,
  shares: count,
  gained: count,
  lost: count,
});
export type VideoStats = z.infer<typeof videoStats>;
export const upload = z.object({
  id: videoId,
  title: z.string(),
  published: utcTimestamp,
  pacificDay: calendarDay,
  duration: count,
});
export type Upload = z.infer<typeof upload>;
export const videoWindow = z.enum(["recent", "1", "7"]);
export type VideoWindow = z.infer<typeof videoWindow>;
export const retention = z.array(
  z.tuple([z.number().min(0).max(1), z.number().nonnegative()]),
);
const comparison = z.object({
  uploads: upload.array(),
  stats: videoStats.array(),
  through: calendarDay.nullable(),
});
export type Comparison = z.infer<typeof comparison>;
export function videoPeriod(
  video: Upload,
  window: VideoWindow,
  start: CalendarDay,
  through: CalendarDay | null,
) {
  if (!through) return null;
  if (window === "recent")
    return video.pacificDay <= through ? { start, end: through } : null;
  if (video.pacificDay < start) return null;
  const after = (n: number) => addCalendarDays(video.pacificDay, n);
  const end = after(Number(window));
  return end <= through ? { start: after(1), end } : null;
}
export const report = z.discriminatedUnion("service", [
  z.object({
    ...range,
    service: z.literal("youtube"),
    comparison: comparison.optional(),
    rows: z.array(
      z.object({
        day: calendarDay,
        views: count,
        minutes: count,
        gained: count,
        lost: count,
      }),
    ),
  }),
  z.object({
    ...range,
    service: z.literal("adsense"),
    currency: z.string(),
    rows: z.array(
      z.object({
        day: calendarDay,
        domain: z.string(),
        earnings: z.number(),
        views: count,
        clicks: count,
      }),
    ),
  }),
]);
export type Report = z.infer<typeof report>;
export const connections = z.object({
  configured: z.boolean(),
  accounts: z.array(
    account.extend({
      attempted: instant.nullable(),
      fetched: instant.nullable(),
      report: report.nullable(),
    }),
  ),
});
export type Connections = z.infer<typeof connections>;
