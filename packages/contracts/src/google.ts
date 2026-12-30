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
const range = { start: z.iso.date(), end: z.iso.date() };
export const report = z.discriminatedUnion("service", [
  z.object({
    ...range,
    service: z.literal("youtube"),
    rows: z.array(
      z.object({
        day: z.iso.date(),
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
        day: z.iso.date(),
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
      attempted: z.int().nullable(),
      fetched: z.int().nullable(),
      report: report.nullable(),
    }),
  ),
});
export type Connections = z.infer<typeof connections>;
