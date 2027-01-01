import { z } from "zod";
import {
  dateKey,
  instant,
  jst,
  shifted,
} from "@business-console/contracts/time";
import { minute } from "@business-console/contracts/analytics";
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

export function minuteRange(start: Date, stop: Date) {
  const from = jst(start);
  const values = Array.from(
    { length: (stop.getTime() - start.getTime()) / minute },
    (_, i) => from.add(i, "minute").format("YYYYMMDDHHmm"),
  );
  return {
    dateRanges: [
      {
        startDate: dateKey(start),
        endDate: dateKey(shifted(stop, -1, "millisecond")),
      },
    ],
    filter: { fieldName: "dateHourMinute", inListFilter: { values } },
  };
}

function clockRange(start: Date, stop: Date, host: object) {
  const { dateRanges, filter } = minuteRange(start, stop);
  return {
    dateRanges,
    dimensionFilter: { andGroup: { expressions: [host, { filter }] } },
  };
}

export async function gameIntervals(
  env: Bindings,
  input: GameIntervalRequest,
  now: Date,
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
  let latest: Date | null = now;
  if (!daily) {
    const recent = latestEvent.parse(
      await run({
        dateRanges: [
          {
            startDate: dateKey(shifted(now, -1, "day")),
            endDate: dateKey(now),
          },
        ],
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
      ? instant.parse(
          stamp.replace(/^(....)(..)(..)(..)(..)$/, "$1-$2-$3T$4:$5:00+09:00"),
        )
      : null;
  }
  if (latest === null && !provisional) return null;
  const minutes = Number(input.minutes);
  function boundary(at: Date) {
    const time = jst(at);
    const midnight = time.startOf("day");
    const periods = Math.floor(time.diff(midnight, "minute") / minutes);
    return midnight.add(periods * minutes, "minute").toDate();
  }
  const latestEnd = boundary(provisional || latest === null ? now : latest);
  const elapsed = Math.floor((now.getTime() - latestEnd.getTime()) / minute);
  const current = input.current && elapsed > 0;
  const end = current
    ? shifted(latestEnd, minutes, "minute")
    : (input.end ?? latestEnd);
  const start = shifted(end, -minutes, "minute");
  const previousStart = shifted(start, -minutes, "minute");
  const recentStop = current ? shifted(start, elapsed, "minute") : end;
  const previousStop = current
    ? shifted(previousStart, elapsed, "minute")
    : start;
  const realtime =
    provisional && (latest === null || recentStop > latest)
      ? await livePages(env, token, now, previousStart, recentStop)
      : undefined;
  async function period(side: "recent" | "previous", start: Date, stop: Date) {
    const date = dateKey(start);
    const periodRange = daily
      ? {
          dateRanges: [{ startDate: date, endDate: date }],
          dimensionFilter: host,
        }
      : clockRange(start, stop, host);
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
            ? realtime(previousStart, previousStop)
            : undefined,
      }
    : undefined;
  const rows = await Promise.all([
    live ? [] : period("recent", start, recentStop),
    live?.previous ? [] : period("previous", previousStart, previousStop),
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
