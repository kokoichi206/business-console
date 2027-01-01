import { z } from "zod";
import type { RealtimeStarts } from "@business-console/contracts/analytics";
import { access, connection, post } from "./analytics.ts";
import type { Bindings } from "./app.ts";

const count = z.tuple([
  z.object({ value: z.string().regex(/^\d+$/).transform(Number) }),
]);
const report = z.object({
  rowCount: z.int().nonnegative().default(0),
  rows: z
    .array(
      z.object({
        dimensionValues: z.tuple([
          z.object({
            value: z
              .string()
              .regex(/^[0-2]\d$/)
              .transform(Number),
          }),
        ]),
        metricValues: count,
      }),
    )
    .default([]),
  totals: z.tuple([z.object({ metricValues: count.optional() })]),
});

export function readRealtimeStarts(
  raw: unknown,
  fetched: Date,
): RealtimeStarts {
  const { rows, rowCount, totals } = report.parse(raw);
  const byMinute = new Map(
    rows.map((r) => [r.dimensionValues[0].value, r.metricValues[0].value]),
  );
  const counts = Array.from(
    { length: 30 },
    (_, i) => byMinute.get(29 - i) ?? 0,
  );
  // 該当イベントがないとき、GA4 は合計行を空のオブジェクトで返す。
  const total = totals[0].metricValues?.[0].value;
  if (
    byMinute.size !== rowCount ||
    rows.length !== rowCount ||
    (total === undefined
      ? rowCount !== 0
      : counts.reduce((sum, n) => sum + n, 0) !== total)
  )
    throw Error("incomplete realtime report");
  return { fetched, counts };
}

export async function fetchRealtimeStarts(env: Bindings) {
  const config = connection(env);
  const token = await access(config);
  const fetched = new Date();
  const raw = await post(
    "https://analyticsdata.googleapis.com/v1beta/properties/" +
      config.property +
      ":runRealtimeReport",
    JSON.stringify({
      minuteRanges: [{ startMinutesAgo: 29, endMinutesAgo: 0 }],
      dimensions: [{ name: "minutesAgo" }],
      metrics: [{ name: "eventCount" }],
      dimensionFilter: {
        filter: {
          fieldName: "eventName",
          stringFilter: {
            matchType: "EXACT",
            caseSensitive: true,
            value: "level_start",
          },
        },
      },
      metricAggregations: ["TOTAL"],
    }),
    token,
  );
  return readRealtimeStarts(raw, fetched);
}
