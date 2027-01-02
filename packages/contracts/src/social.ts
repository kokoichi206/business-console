import { z } from "zod";
export const alias = z.string().regex(/^[a-z][a-z0-9_-]{0,39}$/);
export const postKey = z.strictObject({
  account: alias,
  external_key: z.string().regex(/^[A-Za-z0-9_.:-]{1,120}$/),
});
export const xId = z.string().regex(/^[1-9]\d{0,19}$/);
export const schedule = postKey
  .extend({
    text: z.string().trim().min(1).max(4000),
    scheduled_at: z.iso.datetime({ offset: true }),
    landing_url: z
      .url({ protocol: /^https$/ })
      .max(2048)
      .refine((s) => {
        const u = new URL(s);
        return !u.username && !u.password;
      }),
    metadata: z.record(z.string(), z.json()).optional(),
  })
  .refine(
    (s) => s.text.split("{{link}}").length === 2,
    "本文に {{link}} を 1 回指定してください",
  );
export type Schedule = z.infer<typeof schedule>;
export const maxVideo = 30 * 1024 * 1024;
export const track = postKey.extend({ post_id: xId });
export const key = z.string().trim().min(1).max(4096).regex(/^\S+$/);
export const channel = z.object({
  organization: z.string(),
  channel: z.string(),
  user: xId,
  name: z.string(),
});
export const binding = channel.extend({
  account: alias,
  token: key,
  expires: z.iso.date(),
});
export const permission = z.strictObject({
  account: alias,
  publish: z.boolean(),
  collect: z.boolean(),
});
export const state = z.enum([
  "submitting",
  "scheduled",
  "canceling",
  "canceled",
  "unknown",
  "unconfirmed",
  "failed",
  "published",
  "checking",
]);
export const counts = z.object({
  impression_count: z.int().nonnegative().optional(),
  like_count: z.int().nonnegative().optional(),
  reply_count: z.int().nonnegative().optional(),
  retweet_count: z.int().nonnegative().optional(),
  quote_count: z.int().nonnegative().optional(),
  bookmark_count: z.int().nonnegative().optional(),
  url_link_clicks: z.int().nonnegative().optional(),
  user_profile_clicks: z.int().nonnegative().optional(),
  engagements: z.int().nonnegative().optional(),
});
export const sample = z.object({
  at: z.number(),
  metrics: counts.nullable(),
  error: z.string().nullable(),
});
export const accountInfo = permission.extend({
  name: z.string(),
  expires: z.string(),
  connected: z.boolean(),
});
export const publication = z.object(postKey.shape).extend({
  status: state,
  text: z.string(),
  url: z.string().nullable(),
  scheduled: z.number().nullable(),
  published: z.number().nullable(),
  post_id: xId.nullable(),
  metadata: z.record(z.string(), z.json()),
  next: z.number().nullable(),
  latest: sample.nullable(),
});
export const report = z.object({ post: publication, samples: z.array(sample) });
export type Publication = z.infer<typeof publication>;
export type Sample = z.infer<typeof sample>;
export function checkpoint(
  published: number,
  samples: Sample[],
  hours: number,
) {
  const time = published + hours * 3600000;
  return samples.find(
    (row) =>
      row.metrics !== null &&
      row.at >= time &&
      row.at - time <= (hours <= 24 ? 5 : 30) * 60000,
  );
}

export const manualMetrics = z.record(
  z.string(),
  z.object({
    value: z.int().nonnegative(),
    raw: z.string(),
    precision: z.enum(["rounded", "exact"]),
    unit: z.string(),
  }),
);
export const manualRecord = z.object({
  title: z.string().nullish(),
  post_id: xId,
  published: z.int(),
  at: z.int(),
  source: z.enum(["x_analytics", "x_public"]),
  resolution: z.enum(["hour", "minute", "instant"]),
  values: manualMetrics,
});
export type ManualRecord = z.infer<typeof manualRecord>;
