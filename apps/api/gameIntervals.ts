import { z } from "zod";
import { dateKey, day, jst } from "@business-console/contracts/analytics";
import {
  type GameIntervalRequest,
  type GameIntervalReport,
} from "@business-console/contracts/site-events";
import { access, connection, metadata, post } from "./analytics.ts";
import type { Bindings } from "./app.ts";
import { livePages } from "./livePages.ts";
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
  const provisional = !daily && input.provisional;
  let latest: number | null = now;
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
    latest = stamp
      ? Date.parse(
          stamp.replace(/^(....)(..)(..)(..)(..)$/, "$1-$2-$3T$4:$5:00+09:00"),
        )
      : null;
  }
  const duration = Number(input.minutes) * 60000;
  const boundary = Math.floor(now / duration) * duration;
  const elapsed = Math.floor((now - boundary) / 60000);
  if (latest === null && !provisional) return null;
  const latestEnd = daily
    ? Date.parse(dateKey(now) + "T00:00:00+09:00")
    : provisional || latest === null
      ? boundary
      : Math.floor(latest / duration) * duration;
  const current = input.current && elapsed > 0;
  const end = current ? boundary + duration : (input.end ?? latestEnd);
  const span = current ? elapsed * 60000 : duration;
  const start = end - duration;
  const recentStop = start + span;
  const previousStop = recentStop - duration;
  const realtime =
    provisional && (latest === null || recentStop > latest)
      ? await livePages(env, token, now, start - duration, recentStop)
      : undefined;
  async function period(side: "recent" | "previous", stop: number) {
    const date = dateKey(stop - duration);
    const periodRange = daily
      ? {
          dateRanges: [{ startDate: date, endDate: date }],
          dimensionFilter: host,
        }
      : clockRange(stop - duration, stop - duration + span, host);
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
  const live = realtime
    ? {
        recent: realtime(start, recentStop),
        previous:
          latest === null || previousStop > latest
            ? realtime(start - duration, previousStop)
            : undefined,
      }
    : undefined;
  const rows = await Promise.all([
    live ? [] : period("recent", end),
    live?.previous ? [] : period("previous", start),
  ]);
  return {
    latest,
    end,
    rows: rows.flat(),
    ...(live && { live }),
    ...(provisional && { latestEnd, canOpenCurrent: elapsed > 0 }),
    ...(current && { observedMinutes: elapsed }),
  };
}
