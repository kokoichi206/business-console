import { z } from "zod";
import { dateKey, jst, shifted } from "@business-console/contracts/time";
import { day, hour } from "@business-console/contracts/analytics";
import {
  gameTrendHistory,
  intervalLength,
  trendBins,
  type GameTrendRequest,
  type GameTrendHistory,
} from "@business-console/contracts/site-events";
import { access, connection, post } from "./analytics.ts";
import type { Bindings } from "./app.ts";
import { minuteRange } from "./gameIntervals.ts";
import { pageMetrics } from "./pages.ts";

const pathOnly = z.tuple([z.string().min(1)]);
const pathAndTime = z.tuple([z.string().min(1), z.string()]);

function exact(fieldName: string, value: string) {
  return {
    filter: {
      fieldName,
      stringFilter: { value, matchType: "EXACT", caseSensitive: true },
    },
  };
}

export async function gameTrend(
  env: Bindings,
  { interval, end, event, observedMinutes }: GameTrendRequest,
) {
  const cfg = connection(env);
  const token = await access(cfg);
  const duration = intervalLength(interval);
  // 表とグラフの取得時刻のずれで値が変わらないように、末尾の 2 区間は表の値を使う。
  const start = shifted(end, -trendBins[interval] * duration, "millisecond");
  const stop = shifted(end, -2 * duration, "millisecond");
  const history: GameTrendHistory = Array.from(
    { length: trendBins[interval] - 2 },
    () => [],
  );
  async function query(
    from: Date,
    to: Date,
    dimensions: string[],
    filters: object[],
  ) {
    return pageMetrics(
      await post(
        "https://analyticsdata.googleapis.com/v1beta/properties/" +
          cfg.property +
          ":runReport",
        JSON.stringify({
          dateRanges: [
            {
              startDate: dateKey(from),
              endDate: dateKey(shifted(to, -1, "millisecond")),
            },
          ],
          dimensions: dimensions.map((name) => ({ name })),
          metrics: [{ name: "eventCount" }, { name: "totalUsers" }],
          dimensionFilter: {
            andGroup: {
              expressions: [
                exact("hostName", cfg.host),
                exact("eventName", event),
                ...filters,
              ],
            },
          },
          limit: "10000",
        }),
        token,
      ),
    );
  }
  if (interval === "week") {
    // 複数の期間を 1 レポートに含めると未報告の行がゼロで埋まる。
    await Promise.all(
      history.map(async (bin, i) => {
        const from = shifted(start, i * duration, "millisecond");
        const rows = await query(
          from,
          shifted(from, duration, "millisecond"),
          ["pagePath"],
          [],
        );
        for (const { dims, metricValues } of rows)
          bin.push([...pathOnly.parse(dims), ...metricValues]);
      }),
    );
  } else {
    const daily = duration === day;
    const dimension = daily ? "date" : "dateHour";
    const key = (at: Date) => jst(at).format(daily ? "YYYYMMDD" : "YYYYMMDDHH");
    // 時間ごとの前半と後半を別々に絞り、各区間内の重複を GA4 で除く。
    const parts = duration === hour / 2 ? 2 : 1;
    async function part(offset: number) {
      const bins = new Map<string, GameTrendHistory[number]>();
      const minutes: string[] = [];
      for (const [i, bin] of history.entries()) {
        if (i % parts !== offset) continue;
        const at = shifted(start, i * duration, "millisecond");
        bins.set(key(at), bin);
        if (!daily)
          minutes.push(
            ...minuteRange(
              at,
              shifted(at, observedMinutes ?? Number(interval), "minute"),
            ).filter.inListFilter.values,
          );
      }
      const filters = daily
        ? []
        : [
            {
              filter: {
                fieldName: "dateHourMinute",
                inListFilter: { values: minutes },
              },
            },
          ];
      const rows = await query(start, stop, ["pagePath", dimension], filters);
      for (const { dims, metricValues } of rows) {
        const [path, time] = pathAndTime.parse(dims);
        const bin = bins.get(time);
        if (!bin) throw Error("unexpected report interval");
        bin.push([path, ...metricValues]);
      }
    }
    await Promise.all(
      Array.from({ length: parts }, (_, offset) => part(offset)),
    );
  }
  return gameTrendHistory.parse(history);
}
