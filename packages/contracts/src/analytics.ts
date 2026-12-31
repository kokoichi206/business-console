import { z } from "zod";
export const hour = 3600000;
export const day = 24 * hour;
export const jst = (time: number) =>
  new Date(time + 9 * hour).toISOString().slice(0, 16);
export const dateKey = (time: number) => jst(time).slice(0, 10);
export const gamePath = z
  .string()
  .regex(/^\/[a-z0-9_-]+(?:\/[a-z0-9_-]+)*$/i)
  .max(180);
export const launch = z.strictObject({
  path: gamePath,
  launched: z
    .int()
    .nonnegative()
    .max(253402268399999)
    .multipleOf(60000)
    .nullable(),
});
export const point = z.tuple([
  z.int(),
  gamePath,
  z.string(),
  z.int().nonnegative(),
]);
export type Point = z.infer<typeof point>;
export const snapshot = z.object({
  days: z.array(
    z.object({ day: z.iso.date(), fetched: z.int(), points: z.array(point) }),
  ),
  launches: z.array(launch),
  error: z.string().nullable(),
  started: z.int().nullable(),
  running: z.boolean(),
});
export type Snapshot = z.infer<typeof snapshot>;

export const realtimeStarts = z.object({
  fetched: z.int(),
  counts: z.array(z.int().nonnegative()).length(30),
});
export type RealtimeStarts = z.infer<typeof realtimeStarts>;

const people = z.int().nonnegative();
const audienceCounts = z.object({ active: people, total: people });
export const dailyAudience = z.object({
  site: audienceCounts,
  returning: audienceCounts.nullable(),
  firstSession: audienceCounts.nullable(),
  players: audienceCounts.nullable(),
  games: z.array(
    audienceCounts.extend({
      path: z.string().min(1),
      unionYesterday: people.nullable(),
      unionWeekAgo: people.nullable(),
    }),
  ),
});
export type DailyAudience = z.infer<typeof dailyAudience>;
export const audienceHistory = z.array(
  z.object({
    day: z.iso.date(),
    fetched: z.int(),
    payload: dailyAudience,
  }),
);
export type AudienceHistory = z.infer<typeof audienceHistory>;
