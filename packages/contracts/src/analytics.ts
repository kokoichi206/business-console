import { z } from "zod";
import { instant, jstDay } from "./time.ts";

export const minute = 60_000;
export const hour = 60 * minute;
export const day = 24 * hour;
export const gamePath = z
  .string()
  .regex(/^\/[a-z0-9_-]+(?:\/[a-z0-9_-]+)*$/i)
  .max(180);
export const launch = z.strictObject({
  path: gamePath,
  launched: instant
    .refine(
      (time) =>
        time.getTime() >= 0 &&
        time.getTime() <= 253402268399999 &&
        time.getTime() % minute === 0,
    )
    .nullable(),
});

const pointFields = [gamePath, z.string(), z.int().nonnegative()] as const;
// D1 の日別 JSON は既存のミリ秒表現を維持する。API では他の日時と同じ ISO 形式で返す。
export const storedPoint = z.tuple([
  z.int().brand<"EpochMilliseconds">(),
  ...pointFields,
]);
export type StoredPoint = z.infer<typeof storedPoint>;
const point = z.tuple([instant, ...pointFields]);
export type Point = z.infer<typeof point>;
export const snapshot = z.object({
  days: z.array(
    z.object({ day: jstDay, fetched: instant, points: z.array(point) }),
  ),
  launches: z.array(launch),
  error: z.string().nullable(),
  started: instant.nullable(),
  running: z.boolean(),
});
export type Snapshot = z.infer<typeof snapshot>;

export const realtimeStarts = z.object({
  fetched: instant,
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
    day: jstDay,
    fetched: instant,
    payload: dailyAudience,
  }),
);
export type AudienceHistory = z.infer<typeof audienceHistory>;
