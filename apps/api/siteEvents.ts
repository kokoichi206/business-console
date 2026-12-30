import { z } from "zod";
import { dateKey, day } from "@business-console/contracts/analytics";
import {
  eventRow,
  siteIds,
  siteReport,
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
export function parseEvents(json: unknown, start: string, end: string) {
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
  const now = Date.now(),
    startDate = dateKey(now - 27 * day),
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
        await env.DB.prepare(
          "INSERT INTO site_reports(scope,attempted) VALUES(?,?) ON CONFLICT(scope) DO UPDATE SET attempted=excluded.attempted WHERE attempted<excluded.attempted",
        )
          .bind(site.scope, now)
          .run();
        throw Error("Site report failed: " + site.id);
      }
      await env.DB.prepare(
        "INSERT INTO site_reports(scope,attempted,fetched,payload) VALUES(?,?,?,?) ON CONFLICT(scope) DO UPDATE SET attempted=excluded.attempted,fetched=excluded.fetched,payload=excluded.payload WHERE attempted<=excluded.attempted",
      )
        .bind(site.scope, now, now, JSON.stringify(rows))
        .run();
    }),
  );
  if (results.some((r) => r.status === "rejected"))
    throw Error("Site sync failed");
}
export function loadSites(env: Bindings) {
  return Promise.all(
    targets(env).map(async ({ id, scope }) => {
      const r = await env.DB.prepare(
        "SELECT attempted,fetched,payload FROM site_reports WHERE scope=?",
      )
        .bind(scope)
        .first<{
          attempted: number;
          fetched: number | null;
          payload: string | null;
        }>();
      return siteReport.parse({
        id,
        failed: r?.attempted !== r?.fetched,
        snapshot: r?.payload
          ? {
              fetched: r.fetched,
              rows: z.array(eventRow).parse(JSON.parse(r.payload)),
            }
          : null,
      });
    }),
  );
}
