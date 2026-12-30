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
    attempted: z.int().nullable(),
    fetched: z.int().nullable(),
    rows: pageRow.array().nullable(),
  }),
);
export type PageReport = z.infer<typeof pageReports>[number];
