import { z } from "zod";
export const sources = {
  traffic: {
    label: "Cloudflare · 全通信",
    measures: {
      requests: "リクエスト",
      bytes: "転送量 (MB)",
      errors: "エラー率 (%)",
    },
    groups: ["time", "path", "country", "device", "status", "browser", "cache"],
  },
  html: {
    label: "Cloudflare · HTML 配信",
    measures: { requests: "配信件数", visits: "訪問数", bytes: "転送量 (MB)" },
    groups: ["time", "path", "country", "device", "browser"],
  },
  stream: {
    label: "GA4 · 今日の速報",
    measures: {
      events: "イベント数",
      users: "識別できたユーザー数",
      ratio: "イベント数の比率 (%)",
    },
    groups: ["time", "path", "event"],
  },
  events: {
    label: "GA4 · イベント",
    measures: { events: "イベント数", ratio: "イベント数の比率 (%)" },
    groups: ["time", "path", "event"],
  },
  audience: {
    label: "GA4 · 日別人数",
    measures: { active: "アクティブユーザー", players: "ゲーム開始人数" },
    groups: ["time"],
  },
  channels: {
    label: "GA4 · 流入",
    measures: { events: "イベント数" },
    groups: ["time", "path", "channel", "source", "campaign"],
  },
} as const;
export const groups = {
  time: "時系列",
  path: "ページ",
  country: "国",
  device: "端末",
  status: "HTTP ステータス",
  browser: "ブラウザ",
  cache: "キャッシュ",
  event: "イベント",
  channel: "流入チャネル",
  source: "参照元 / メディア",
  campaign: "キャンペーン",
};
export const grains = { half: "30 分", hour: "1 時間", day: "日", week: "週" };
export const charts = {
  line: "折れ線",
  bar: "棒",
  table: "表",
  number: "数値",
};
const word = z.string().trim().min(1).max(60);
const filter = z.string().trim().max(180);
const clockTime = z.iso.time({ precision: -1 });
const minute = z.string().regex(/^[0-5]\d$/);
export const refreshPause = z
  .discriminatedUnion("cycle", [
    z.strictObject({
      cycle: z.literal("day"),
      start: clockTime,
      end: clockTime,
    }),
    z.strictObject({ cycle: z.literal("hour"), start: minute, end: minute }),
  ])
  .refine((p) => p.start !== p.end);
export type RefreshPause = z.infer<typeof refreshPause>;
export const preset = z
  .strictObject({
    board: word,
    title: word,
    source: z.enum([
      "stream",
      "traffic",
      "html",
      "events",
      "audience",
      "channels",
    ]),
    measure: z.enum([
      "users",
      "requests",
      "bytes",
      "errors",
      "visits",
      "events",
      "ratio",
      "active",
      "players",
    ]),
    group: z.enum([
      "time",
      "path",
      "country",
      "device",
      "status",
      "browser",
      "cache",
      "event",
      "channel",
      "source",
      "campaign",
    ]),
    grain: z.enum(["half", "hour", "day", "week"]),
    chart: z.enum(["line", "bar", "table", "number"]),
    days: z.int().min(1).max(90),
    pause: refreshPause.optional(),
    frequency: z.union([
      z.literal(0),
      z.literal(15),
      z.literal(60),
      z.literal(1440),
    ]),
    path: filter,
    event: filter,
    denominator: filter,
    country: filter,
    channel: filter,
    limit: z.int().min(1).max(50),
  })
  .refine((q) => {
    const s = sources[q.source];
    return (
      Object.hasOwn(s.measures, q.measure) &&
      s.groups.some((g) => g === q.group) &&
      (q.source !== "audience" ||
        (q.grain === "day" && q.chart !== "number")) &&
      (q.source !== "channels" || ["day", "week"].includes(q.grain)) &&
      (q.measure !== "ratio" ||
        (q.event && q.denominator && q.group !== "event")) &&
      (q.source !== "stream" || (q.days === 1 && q.grain !== "week")) &&
      (!q.event ||
        q.source === "stream" ||
        q.source === "events" ||
        q.source === "channels") &&
      (!q.channel || q.source === "channels") &&
      (!q.country || q.source === "html" || q.source === "traffic") &&
      ((q.chart !== "line" && q.chart !== "number") || q.group === "time") &&
      (q.group !== "event" || !q.event) &&
      (q.group !== "time" ||
        q.chart === "number" ||
        q.days * { half: 48, hour: 24, day: 1, week: 1 }[q.grain] <= 720)
    );
  }, "指標と集計条件を確認してください。時系列は 720 点以内です。");
export type Preset = z.infer<typeof preset>;
export const readSql = z
  .string()
  .trim()
  .max(12000)
  .transform((s) => s.replace(/;$/, "").trim())
  .refine(
    (s) =>
      /^(SELECT|WITH)\b/i.test(s) &&
      !/[;\0]/.test(s) &&
      !/\b(INSERT|UPDATE|DELETE|REPLACE|MERGE|TRUNCATE|CREATE|DROP|ALTER|ATTACH|DETACH|PRAGMA|VACUUM|EXECUTE|CALL|EXPORT|GRANT|REVOKE|EXTERNAL_QUERY|LOAD_EXTENSION)\b/i.test(
        s,
      ),
    "SELECT または WITH で始まる読み取り専用の SQL を 1 文だけ入力してください。",
  );
export const sqlDefinition = z.strictObject({
  source: z.enum(["bigquery", "d1"]),
  board: word,
  title: word,
  chart: preset.shape.chart,
  frequency: preset.shape.frequency,
  pause: preset.shape.pause,
  sql: readSql,
});
export type SqlDefinition = z.infer<typeof sqlDefinition>;
export const intervals = {
  1: "1 分",
  5: "5 分",
  30: "30 分",
  60: "1 時間",
  1440: "1 日",
};
export const seriesItem = sqlDefinition
  .pick({ source: true, sql: true })
  .extend({
    name: word,
    axis: z.enum(["left", "right"]),
  });
export type SeriesItem = z.infer<typeof seriesItem>;
export const seriesDefinition = sqlDefinition
  .pick({ board: true, title: true, frequency: true, pause: true })
  .extend({
    source: z.literal("series"),
    chart: z.literal("line"),
    interval: z.literal([1, 5, 30, 60, 1440]),
    series: z
      .array(seriesItem)
      .min(2)
      .max(4)
      .refine(
        (items) => new Set(items.map((s) => s.name)).size === items.length,
      ),
  });
export type SeriesDefinition = z.infer<typeof seriesDefinition>;
export const definition = z.discriminatedUnion("source", [
  seriesDefinition,
  preset,
  sqlDefinition,
]);
export type Definition = z.infer<typeof definition>;
export const tags = z
  .array(word.regex(/^[^,、]+$/).refine((name) => name !== "すべて"))
  .transform((values) => [...new Set(values)])
  .refine((values) => values.length <= 20);
// 「数値」だけはグラフの形とともに集計単位も期間全体に変わる。
export function querySpec(d: Preset) {
  return {
    source: d.source,
    measure: d.measure,
    group: d.group,
    grain: d.grain,
    days: d.days,
    path: d.path,
    event: d.event,
    denominator: d.denominator,
    country: d.country,
    channel: d.channel,
    limit: d.limit,
    total: d.chart === "number",
  };
}
export type QuerySpec = ReturnType<typeof querySpec>;
export function sameQuery(a: Definition, b: Definition) {
  if (a.source === "series" || b.source === "series")
    return (
      a.source === "series" &&
      b.source === "series" &&
      a.interval === b.interval &&
      a.series.length === b.series.length &&
      a.series.every(
        (s, i) =>
          s.source === b.series[i]?.source && s.sql === b.series[i]?.sql,
      )
    );
  if ("sql" in a || "sql" in b)
    return "sql" in a && "sql" in b && a.source === b.source && a.sql === b.sql;
  return JSON.stringify(querySpec(a)) === JSON.stringify(querySpec(b));
}
export const points = z
  .array(z.object({ label: z.string(), value: z.number().nullable() }))
  .max(720);
export type Points = z.infer<typeof points>;
export const timeline = z.object({
  rows: z
    .array(
      z.object({
        label: z.string(),
        values: z.array(z.number().nullable()).min(2).max(4),
      }),
    )
    .max(720),
});
export type Timeline = z.infer<typeof timeline>;
export const chartResult = z.union([points, timeline]);
export type ChartResult = z.infer<typeof chartResult>;
export const card = z.object({
  id: z.string(),
  revision: z.string(),
  definition,
  tags,
  result: chartResult.nullable(),
  updated: z.number().nullable(),
  attempted: z.number().nullable(),
  failure: z.string().nullable(),
  through: z.string().nullable(),
  running: z.boolean(),
});
export type Card = z.infer<typeof card>;

export const pageSize = 8;
export const cardFilter = z.strictObject({
  board: z.string().max(60),
  include: z.boolean(),
  offset: z.int().nonnegative(),
});
export type CardFilter = z.infer<typeof cardFilter>;
export const page = z.object({
  cards: card.array().max(pageSize),
  total: z.int().nonnegative(),
  hasStream: z.boolean(),
  tags: z.array(z.string()),
});
export type BoardPage = z.infer<typeof page>;
export const versions = card
  .pick({
    id: true,
    revision: true,
    updated: true,
    attempted: true,
    running: true,
    failure: true,
  })
  .array()
  .min(1)
  .max(pageSize);
export type Versions = z.infer<typeof versions>;
