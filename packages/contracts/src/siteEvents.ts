import { z } from "zod";
export const siteIds = ["blog", "shop"] as const;
export type SiteId = (typeof siteIds)[number];
export const eventRow = z.tuple([
  z.iso.date(),
  z.string().min(1),
  z.int().nonnegative(),
]);
export const siteReport = z.object({
  id: z.enum(siteIds),
  failed: z.boolean(),
  snapshot: z
    .object({
      fetched: z.int(),
      rows: z.array(eventRow),
    })
    .nullable(),
});
export type SiteReport = z.infer<typeof siteReport>;
export const siteReports = z.array(siteReport);
