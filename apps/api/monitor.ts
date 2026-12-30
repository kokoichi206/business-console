import { z } from "zod";
import type { Bindings } from "./app.ts";
import { access, connection, post, metadata, cell } from "./analytics.ts";
import { dateKey, hour } from "@business-console/contracts/analytics";
const numberCell = z.object({
  value: z
    .string()
    .regex(/^\d+$/)
    .transform(Number)
    .pipe(z.int().nonnegative()),
});
const realtimeMetrics = z
  .tuple([numberCell, numberCell])
  .transform(([users, views]) => ({
    activeUsers: users.value,
    screenPageViews: views.value,
  }));
const realtime = z.object({
  rowCount: z.int().nonnegative().default(0),
  rows: z
    .array(
      z.object({
        dimensionValues: z.tuple([cell]),
        metricValues: realtimeMetrics,
      }),
    )
    .default([]),
  totals: z.tuple([z.object({ metricValues: realtimeMetrics })]),
});
export function realtimeSummary(value: unknown) {
  const { rowCount, rows, totals } = realtime.parse(value);
  if (rowCount !== rows.length) throw Error("Partial realtime data");
  return {
    minutes: 30,
    all: totals[0].metricValues,
    byTitle: rows.map((r) => ({
      title: r.dimensionValues[0].value,
      ...r.metricValues,
    })),
  };
}
const report = z.object({
  metadata,
  rowCount: z.int().nonnegative().default(0),
  rows: z
    .array(
      z.object({
        dimensionValues: z.tuple([cell]),
        metricValues: z.tuple([numberCell]),
      }),
    )
    .default([]),
});
export function distribution(value: unknown) {
  const { metadata: m, rowCount, rows } = report.parse(value);
  if (
    m.subjectToThresholding ||
    m.samplingMetadatas?.length ||
    m.dataLossFromOtherRow ||
    rows.length !== rowCount
  )
    throw Error("Partial report");
  const counts = new Map<string, number>();
  for (const {
    dimensionValues: [{ value: key }],
    metricValues: [{ value: n }],
  } of rows) {
    if (key === "(other)" || counts.has(key))
      throw Error("Incomplete distribution");
    counts.set(key, n);
  }
  return counts;
}
export function percentStats(counts: ReadonlyMap<string, number>) {
  const entries = [...counts]
    .flatMap(([key, n]) => {
      if (!key || key === "(not set)") return [];
      if (!/^(100|[1-9]?\d)%$/.test(key)) throw Error("Invalid percentage");
      return [{ pct: Number(key.slice(0, -1)), n }];
    })
    .sort((a, b) => a.pct - b.pct);
  const size = entries.reduce((sum, e) => sum + e.n, 0);
  if (!size) return null;
  function at(index: number) {
    let cumulative = 0;
    for (const { n, pct } of entries) {
      cumulative += n;
      if (cumulative > index) return pct;
    }
    throw Error("Missing percentile");
  }
  const weightedSum = entries.reduce((sum, e) => sum + e.n * e.pct, 0);
  return {
    size,
    median: (at(Math.floor((size - 1) / 2)) + at(Math.floor(size / 2))) / 2,
    weightedSum,
    mean: weightedSum / size,
  };
}
export function strawberry(counts: ReadonlyMap<string, number>) {
  const yes = counts.get("いちご") ?? 0,
    no = counts.get("なし") ?? 0;
  const denominator = yes + no;
  return {
    strawberry: yes,
    none: no,
    denominator,
    percent: denominator ? (100 * yes) / denominator : null,
  };
}
const exact = (fieldName: string, value: string) => ({
  filter: {
    fieldName,
    stringFilter: { matchType: "EXACT", caseSensitive: true, value },
  },
});
type Config = ReturnType<typeof connection>;
const endpoint = (c: Config) =>
  "https://analyticsdata.googleapis.com/v1beta/properties/" + c.property;
async function live(c: Config) {
  return realtimeSummary(
    await post(
      endpoint(c) + ":runRealtimeReport",
      JSON.stringify({
        dimensions: [{ name: "unifiedScreenName" }],
        metrics: [{ name: "activeUsers" }, { name: "screenPageViews" }],
        metricAggregations: ["TOTAL"],
      }),
      await access(c),
    ),
  );
}
async function bite(c: Config, startDate: string, endDate: string) {
  const token = await access(c);
  async function counts(name: string) {
    const payload = {
      dateRanges: [{ startDate, endDate }],
      dimensions: [{ name }],
      metrics: [{ name: "eventCount" }],
      dimensionFilter: {
        andGroup: {
          expressions: [
            exact("hostName", c.host),
            {
              filter: {
                fieldName: "pagePath",
                stringFilter: {
                  matchType: "FULL_REGEXP",
                  caseSensitive: true,
                  value: "/bite/?",
                },
              },
            },
            ...(name === "eventName" ? [] : [exact("eventName", "level_end")]),
          ],
        },
      },
    };
    return distribution(
      await post(endpoint(c) + ":runReport", JSON.stringify(payload), token),
    );
  }
  const [events, food, give, take, givePct, takePct, matchPct] =
    await Promise.all([
      counts("eventName"),
      counts("customEvent:bite_food"),
      counts("customEvent:bite_give_part"),
      counts("customEvent:bite_take_part"),
      counts("customEvent:bite_give_pct"),
      counts("customEvent:bite_take_pct"),
      counts("customEvent:bite_match_pct"),
    ]);
  const keys = [
    "level_start",
    "level_end",
    "invite_share",
    "invite_complete",
    "result_share",
  ];
  return {
    startDate,
    endDate,
    path: "/bite/",
    events: Object.fromEntries(keys.map((k) => [k, events.get(k) ?? null])),
    food: Object.fromEntries(food),
    give: strawberry(give),
    take: strawberry(take),
    givePct: percentStats(givePct),
    takePct: percentStats(takePct),
    matchPct: percentStats(matchPct),
  };
}
const boothReport = z.object({
  metadata,
  rowCount: z.int().nonnegative().default(0),
  rows: z
    .array(
      z.object({
        dimensionValues: z.tuple([cell, cell, cell, cell]),
        metricValues: z.tuple([numberCell]),
      }),
    )
    .default([]),
});
type Monitor = NonNullable<Config["monitor"]>;
export function boothSummary(
  data: unknown,
  shop: Monitor["booth"],
  endDate: string,
) {
  const { metadata: m, rows, rowCount } = boothReport.parse(data);
  if (
    m.subjectToThresholding ||
    m.samplingMetadatas?.length ||
    m.dataLossFromOtherRow ||
    rows.length !== rowCount
  )
    throw Error("Partial BOOTH response");
  const views = rows.flatMap(
    ({
      dimensionValues: [time, host, path, source],
      metricValues: [count],
    }) => {
      if (host.value !== shop.host && host.value !== "booth.pm") return [];
      const url = new URL(path.value, "https://booth.pm");
      const product = url.pathname.match(
        /^\/(?:[a-zA-Z-]+\/)?items\/(\d+)\/?$/,
      )?.[1];
      if (product !== shop.free && product !== shop.paid) return [];
      const via = url.searchParams.get("via");
      return [
        {
          dateHour: time.value,
          item: product === shop.free ? "free" : "paid",
          sourceMedium: source.value,
          via:
            via === null
              ? null
              : ["nodo-listing", "nodo-trial", "nodo-web"].includes(via)
                ? via
                : "other",
          views: count.value,
        },
      ];
    },
  );
  return { startDate: shop.start, endDate, views };
}
async function booth(c: Config, shop: Monitor["booth"], endDate: string) {
  const result = await post(
    "https://analyticsdata.googleapis.com/v1beta/properties/" +
      shop.property +
      ":runReport",
    JSON.stringify({
      dateRanges: [{ startDate: shop.start, endDate }],
      dimensions: [
        "dateHour",
        "hostName",
        "pagePathPlusQueryString",
        "sessionSourceMedium",
      ].map((name) => ({ name })),
      metrics: [{ name: "screenPageViews" }],
      dimensionFilter: {
        andGroup: {
          expressions: [
            exact("eventName", "page_view"),
            {
              filter: {
                fieldName: "pagePath",
                stringFilter: {
                  matchType: "FULL_REGEXP",
                  value:
                    "/([a-zA-Z-]+/)?items/(" +
                    shop.free +
                    "|" +
                    shop.paid +
                    ")/?",
                },
              },
            },
          ],
        },
      },
    }),
    await access(c),
  );
  return boothSummary(result, shop, endDate);
}
type Kind = "live" | "bite" | "booth";
function scope(c: Config, settings: Monitor, kind: Kind) {
  const shop = settings.booth;
  return kind === "booth"
    ? [shop.property, shop.host, shop.free, shop.paid, shop.start].join(":")
    : c.scope + ":" + settings.start;
}
export async function sample(env: Bindings, kind: Kind) {
  const c = connection(env);
  if (!c.monitor) return;
  const now = Date.now(),
    key = scope(c, c.monitor, kind);
  const save = (payload: string | null) =>
    env.DB.prepare(
      "INSERT INTO monitor_samples(scope,kind,observed,payload) VALUES(?,?,?,?) ON CONFLICT DO NOTHING",
    ).bind(key, kind, now, payload);
  let payload: string | null = null;
  try {
    const result =
      kind === "live"
        ? await live(c)
        : kind === "bite"
          ? await bite(c, c.monitor.start, dateKey(now))
          : await booth(c, c.monitor.booth, dateKey(now));
    payload = JSON.stringify(result);
  } finally {
    await env.DB.batch([
      save(payload),
      env.DB.prepare(
        "DELETE FROM monitor_samples WHERE scope=? AND kind=? AND observed<?",
      ).bind(key, kind, now - 48 * hour),
    ]);
  }
}
export async function recent(env: Bindings, kind: Kind) {
  if (!env.ANALYTICS) return null;
  const c = connection(env);
  if (!c.monitor) return null;
  const minutes = { live: 7, bite: 18, booth: 70 }[kind];
  const row = await env.DB.prepare(
    "SELECT observed,payload FROM monitor_samples WHERE scope=? AND kind=? AND observed>=? ORDER BY observed DESC LIMIT 1",
  )
    .bind(scope(c, c.monitor, kind), kind, Date.now() - minutes * 60000)
    .first<{ observed: number; payload: string | null }>();
  if (!row) return null;
  const value: unknown = row.payload === null ? null : JSON.parse(row.payload);
  return {
    observedAt: new Date(row.observed + 9 * hour)
      .toISOString()
      .replace("Z", "+09:00"),
    value,
  };
}
