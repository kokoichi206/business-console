import { z } from "zod";
import { dateKey, day, jst } from "@business-console/contracts/analytics";
import {
  type GameIntervalRequest,
  type GameIntervalReport,
} from "@business-console/contracts/site-events";
import { access, connection, metadata, post } from "./analytics.ts";
import type { Bindings } from "./app.ts";
import { parsePages } from "./pages.ts";

const latestEvent = z.object({
  metadata,
  rows: z
    .array(
      z.object({
        dimensionValues: z.tuple([
          z.object({ value: z.string().regex(/^\d{12}$/) }),
        ]),
      }),
    )
    .optional(),
});

export function minuteRange(start: number, stop: number) {
  const values = Array.from({ length: (stop - start) / 60000 }, (_, i) =>
    jst(start + i * 60000).replace(/\D/g, ""),
  );
  return {
    dateRanges: [{ startDate: dateKey(start), endDate: dateKey(stop - 1) }],
    filter: { fieldName: "dateHourMinute", inListFilter: { values } },
  };
}

function clockRange(start: number, stop: number, host: object) {
  const { dateRanges, filter } = minuteRange(start, stop);
  return {
    dateRanges,
    dimensionFilter: { andGroup: { expressions: [host, { filter }] } },
  };
}

export async function gameIntervals(
  env: Bindings,
  input: GameIntervalRequest,
  now: number,
): Promise<GameIntervalReport | null> {
  const cfg = connection(env);
  const token = await access(cfg);
  const url =
    "https://analyticsdata.googleapis.com/v1beta/properties/" +
    cfg.property +
    ":runReport";
  const run = (report: object) => post(url, JSON.stringify(report), token);
  const host = {
    filter: {
      fieldName: "hostName",
      stringFilter: {
        matchType: "EXACT",
        value: cfg.host,
        caseSensitive: true,
      },
    },
  };
  const daily = input.minutes === "1440";
  let latest = now;
  if (!daily) {
    const recent = latestEvent.parse(
      await run({
        dateRanges: [{ startDate: dateKey(now - day), endDate: dateKey(now) }],
        dimensions: [{ name: "dateHourMinute" }],
        metrics: [{ name: "eventCount" }],
        dimensionFilter: host,
        orderBys: [
          { dimension: { dimensionName: "dateHourMinute" }, desc: true },
        ],
        limit: "1",
      }),
    );
    const stamp = recent.rows?.[0]?.dimensionValues[0].value;
    if (!stamp) return null;
    latest = Date.parse(
      stamp.replace(/^(....)(..)(..)(..)(..)$/, "$1-$2-$3T$4:$5:00+09:00"),
    );
  }
  const duration = Number(input.minutes) * 60000;
  const end =
    input.end ??
    (daily
      ? Date.parse(dateKey(now) + "T00:00:00+09:00")
      : Math.floor(latest / duration) * duration);
  async function period(side: "recent" | "previous", stop: number) {
    const date = dateKey(stop - duration);
    const periodRange = daily
      ? {
          dateRanges: [{ startDate: date, endDate: date }],
          dimensionFilter: host,
        }
      : clockRange(stop - duration, stop, host);
    return parsePages(
      await run({
        ...periodRange,
        dimensions: [{ name: "pagePath" }, { name: "eventName" }],
        metrics: [{ name: "eventCount" }, { name: "totalUsers" }],
        limit: "10000",
      }),
      false,
      side,
    );
  }
  const rows = await Promise.all([
    period("recent", end),
    period("previous", end - duration),
  ]);
  return { latest, end, rows: rows.flat() };
}
