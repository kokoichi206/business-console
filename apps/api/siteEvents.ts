import { saveSite, siteByScope } from "@business-console/db";
import { z } from "zod";
import {
  dateKey,
  shifted,
  type JstDay,
} from "@business-console/contracts/time";
import {
  eventRow,
  siteIds,
  type SiteReport,
} from "@business-console/contracts/site-events";
import { access, connection, post, metadata, cell } from "./analytics.ts";
import type { Bindings } from "./app.ts";

const report = z.object({
  metadata,
  rowCount: z.int().nonnegative().default(0),
  rows: z
    .array(
      z.object({
        dimensionValues: z.tuple([cell, cell]),
        metricValues: z.tuple([cell]),
      }),
    )
    .default([]),
});
export function parseEvents(json: unknown, start: JstDay, end: JstDay) {
  const { metadata: m, rowCount, rows } = report.parse(json);
  if (
    m.dataLossFromOtherRow ||
    m.subjectToThresholding ||
    m.samplingMetadatas?.length ||
    rowCount !== rows.length
  )
    throw Error("incomplete site report");
  return rows.map(
    ({ dimensionValues: [date, name], metricValues: [count] }) => {
      const iso = date.value.replace(/^(\d{4})(\d{2})(\d{2})$/, "$1-$2-$3");
      if (
        iso < start ||
        iso > end ||
        name.value === "(other)" ||
        !/^\d+$/.test(count.value)
      )
        throw Error("invalid site row");
      return eventRow.parse([iso, name.value, Number(count.value)]);
    },
  );
}
function targets(env: Bindings) {
  const { sites } = connection(env);
  if (!sites) return [];
  return siteIds.map((id) => ({
    ...sites[id],
    id,
    scope: id + ":" + sites[id].property + "@" + sites[id].host,
  }));
}
export async function syncSites(env: Bindings) {
  const sites = targets(env);
  if (!sites.length) return;
  const now = new Date(),
    startDate = dateKey(shifted(now, -27, "day")),
    endDate = dateKey(now);
  const token = access(connection(env));
  const results = await Promise.allSettled(
    sites.map(async (site) => {
      const url =
        "https://analyticsdata.googleapis.com/v1beta/properties/" +
        site.property +
        ":runReport";
      const payload = JSON.stringify({
        dateRanges: [{ startDate, endDate }],
        dimensions: [{ name: "date" }, { name: "eventName" }],
        metrics: [{ name: "eventCount" }],
        dimensionFilter: {
          filter: {
            fieldName: "hostName",
            stringFilter: {
              value: site.host,
              matchType: "EXACT",
              caseSensitive: true,
            },
          },
        },
        limit: "10000",
      });
      let rows;
      try {
        rows = parseEvents(
          await post(url, payload, await token),
          startDate,
          endDate,
        );
      } catch {
        await saveSite(env.DB, site.scope, now, null);
        throw Error("Site report failed: " + site.id);
      }
      await saveSite(env.DB, site.scope, now, rows);
    }),
  );
  if (results.some((r) => r.status === "rejected"))
    throw Error("Site sync failed");
}
export function loadSites(env: Bindings): Promise<SiteReport[]> {
  return Promise.all(
    targets(env).map(async ({ id, scope }) => {
      const r = await siteByScope(env.DB, scope);
      return {
        id,
        failed: r?.attempted.getTime() !== r?.fetched?.getTime(),
        snapshot:
          r?.payload && r.fetched
            ? {
                fetched: r.fetched,
                rows: eventRow.array().parse(r.payload),
              }
            : null,
      };
    }),
  );
}
