import { z } from "zod";
import { shifted } from "@business-console/contracts/time";
import { storeSample } from "@business-console/db";
import { access, connection, post, cell } from "./analytics.ts";
import type { Bindings } from "./app.ts";

const count = z.int().nonnegative();
const metric = z.object({
  value: z.string().regex(/^\d+$/).transform(Number).pipe(count),
});
const report = z.object({
  rowCount: count.default(0),
  rows: z
    .array(
      z.object({
        dimensionValues: z.tuple([
          z.object({
            value: z
              .string()
              .regex(/^\d{2}$/)
              .transform(Number),
          }),
          cell,
        ]),
        metricValues: z.tuple([metric, metric]),
      }),
    )
    .default([]),
});

const minutes = 29;
export const titleMinute = z.tuple([z.string(), count, count]);
export type TitleMinute = z.infer<typeof titleMinute>;

export function readGameMinutes(raw: unknown) {
  const { rowCount, rows } = report.parse(raw);
  if (rows.length !== rowCount) throw Error("Incomplete game minutes");
  const bins: TitleMinute[][] = Array.from({ length: minutes }, () => []);
  for (const {
    dimensionValues: [ago, title],
    metricValues: [views, active],
  } of rows) {
    const bin = bins[minutes - ago.value];
    if (!bin) throw Error("Invalid realtime minute");
    if (title.value === "(other)" || bin.some(([key]) => key === title.value))
      throw Error("Grouped or duplicate title");
    bin.push([title.value, views.value, active.value]);
  }
  return bins;
}

export async function fetchGameMinutes(
  config: ReturnType<typeof connection>,
  token: string,
) {
  const observed = new Date();
  const raw = await post(
    "https://analyticsdata.googleapis.com/v1beta/properties/" +
      config.property +
      ":runRealtimeReport",
    JSON.stringify({
      minuteRanges: [{ startMinutesAgo: minutes, endMinutesAgo: 1 }],
      dimensions: [{ name: "minutesAgo" }, { name: "unifiedScreenName" }],
      metrics: [{ name: "screenPageViews" }, { name: "activeUsers" }],
      limit: "10000",
    }),
    token,
  );
  return { observed, bins: readGameMinutes(raw) };
}

export async function saveGameMinutes(env: Bindings) {
  const config = connection(env);
  const { observed, bins } = await fetchGameMinutes(
    config,
    await access(config),
  );
  await storeSample(
    env.DB,
    {
      kind: "live",
      scope: "game-minutes:" + config.scope,
      observed,
      payload: JSON.stringify(bins),
    },
    shifted(observed, -48, "hour"),
  );
}
