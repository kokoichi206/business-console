import { z } from "zod";
import { saveSite, siteByScope } from "@business-console/db";
import { dateKey, shifted } from "@business-console/contracts/time";
import {
  type PageReport,
  pageRow,
  type PageId,
} from "@business-console/contracts/site-events";
import { access, connection, metadata, cell, post } from "./analytics.ts";
import type { Bindings } from "./app.ts";

const count = cell
  .transform((x) => x.value)
  .pipe(z.string().regex(/^\d+$/))
  .transform(Number);
const result = z.object({
  metadata,
  rowCount: z.int().default(0),
  rows: z
    .array(
      z.object({
        dimensionValues: z.array(cell),
        metricValues: z.tuple([count, count]),
      }),
    )
    .default([]),
});
export function pageMetrics(raw: unknown) {
  const { metadata: m, rows, rowCount } = result.parse(raw);
  if (
    m.dataLossFromOtherRow ||
    m.subjectToThresholding ||
    m.samplingMetadatas?.length ||
    rows.length !== rowCount
  )
    throw Error("incomplete page report");
  return rows.map(({ dimensionValues, metricValues }) => {
    const dims = dimensionValues.map((d) => d.value);
    if (dims.includes("(other)")) throw Error("grouped pages");
    return { dims, metricValues };
  });
}
export function parsePages(
  raw: unknown,
  items: boolean,
  period: "recent" | "previous",
) {
  return pageMetrics(raw).map(({ dims, metricValues }) => {
    if (items) dims.splice(1, 0, "itemName");
    return pageRow.parse([...dims, ...metricValues, period]);
  });
}
export function pageScope(
  id: PageId,
  { property, host }: { property: string; host: string },
) {
  return "pages:" + id + ":" + property + "@" + host;
}
function pageTargets(env: Bindings) {
  const c = connection(env);
  function target(
    id: PageId,
    { property, host }: { property: string; host: string },
  ) {
    return {
      id,
      property,
      host,
      scope: pageScope(id, { property, host }),
    };
  }
  return [
    target("games", c),
    ...(c.sites
      ? [
          target("blog", c.sites.blog),
          target("shop", c.sites.shop),
          target("items", c.sites.shop),
        ]
      : []),
  ];
}
export async function syncPages(env: Bindings) {
  const now = new Date();
  const token = access(connection(env));
  const runs = await Promise.allSettled(
    pageTargets(env).map(async ({ id, scope, property, host }) => {
      const items = id === "items";
      const payload = {
        dimensions: (items ? ["itemName"] : ["pagePath", "eventName"]).map(
          (name) => ({ name }),
        ),
        metrics: (items
          ? ["itemsViewedInList", "itemsClickedInList"]
          : ["eventCount", "totalUsers"]
        ).map((name) => ({ name })),
        dimensionFilter: {
          filter: {
            fieldName: "hostName",
            stringFilter: {
              value: host,
              matchType: "EXACT",
              caseSensitive: true,
            },
          },
        },
        limit: "10000",
      };
      let rows;
      try {
        // 複数の期間をまとめて要求すると、片方にしかない行がもう片方でゼロ補完される。
        const week = async (period: "recent" | "previous", end: number) =>
          parsePages(
            await post(
              "https://analyticsdata.googleapis.com/v1beta/properties/" +
                property +
                ":runReport",
              JSON.stringify({
                ...payload,
                dateRanges: [
                  {
                    startDate: dateKey(shifted(now, -(end + 6), "day")),
                    endDate: dateKey(shifted(now, -end, "day")),
                  },
                ],
              }),
              await token,
            ),
            items,
            period,
          );
        rows = [...(await week("recent", 1)), ...(await week("previous", 8))];
      } finally {
        await saveSite(env.DB, scope, now, rows ?? null);
      }
    }),
  );
  if (runs.some((r) => r.status === "rejected"))
    throw Error("Page sync failed");
}
export function loadPages(env: Bindings): Promise<PageReport[]> {
  return Promise.all(
    pageTargets(env).map(async ({ id, scope }) => {
      const row = await siteByScope(env.DB, scope);
      return {
        id,
        attempted: row?.attempted ?? null,
        fetched: row?.fetched ?? null,
        rows: row?.payload ? pageRow.array().parse(row.payload) : null,
      };
    }),
  );
}
