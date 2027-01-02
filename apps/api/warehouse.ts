import { dateKey } from "@business-console/contracts/time";
import { SignJWT, importPKCS8 } from "jose";
import { z } from "zod";
import { chartSelect, chartPoints, ChartError } from "./chartSql.ts";
import { points, type QuerySpec } from "@business-console/contracts/bi";
import { post } from "./analytics.ts";

export class WaitingForExport extends Error {}
const credential = z.object({
  project: z.string().regex(/^[a-z][a-z0-9-]+$/),
  property: z.string().regex(/^\d+$/),
  email: z.email(),
  key: z.string(),
  host: z.hostname(),
  first: z.iso.date(),
});
type Config = z.infer<typeof credential>;
const clock = {
  half: "FORMAT_DATETIME('%F %H:%M',DATETIME(TIMESTAMP_BUCKET(t,INTERVAL 30 MINUTE),'Asia/Tokyo'))",
  hour: "FORMAT_TIMESTAMP('%F %H:00',t,'Asia/Tokyo')",
  day: "FORMAT_TIMESTAMP('%F',t,'Asia/Tokyo')",
  week: "CAST(DATE_TRUNC(DATE(t,'Asia/Tokyo'),WEEK(MONDAY)) AS STRING)",
};
const measures = {
  users: "COUNT(DISTINCT user_pseudo_id)",
  requests: "SUM(requests)",
  bytes: "ROUND(SUM(sum_edgeResponseBytes)/1000000,2)",
  visits: "SUM(sum_visits)",
  errors:
    "ROUND(100*SAFE_DIVIDE(SUM(IF(edgeResponseStatus>=400,requests,0)),SUM(requests)),2)",
  events: "SUM(n)",
  ratio:
    "ROUND(100*SAFE_DIVIDE(SUM(IF(event=@event,n,0)),SUM(IF(event=@denominator,n,0))),2)",
  active: "MAX(n)",
  players: "MAX(n)",
};
export function buildQuery(
  c: Pick<Config, "project" | "property" | "first" | "host">,
  q: QuerySpec,
  tables: ReadonlySet<string>,
  now = new Date(),
) {
  const live = Array.from(tables).some((t) => /^events_\d{8}$/.test(t));
  const params: Record<string, string> = {};
  const param = (name: string, value: string) => {
    params[name] = value;
    return "@" + name;
  };
  const ga = q.source !== "traffic" && q.source !== "html";
  const table = (dataset: string, name: string) =>
    "`" + c.project + "." + dataset + "." + name + "`";
  const since =
    "TIMESTAMP(DATE_SUB(CURRENT_DATE('Asia/Tokyo'),INTERVAL " +
    (q.days - 1) +
    " DAY),'Asia/Tokyo')";
  const time = "FORMAT_DATE('%Y%m%d',DATE(" + since + ",'Asia/Tokyo'))";
  const filters: string[] = [];
  let source: string;
  if (!ga) {
    const detail =
      q.group !== "time" || q.path || q.country || q.measure === "errors";
    const html = q.source === "html";
    const name = html
      ? detail
        ? "minute_html_pages"
        : "minute_html"
      : detail
        ? "minute_requests"
        : "minute_traffic";
    source =
      "SELECT datetimeMinute t, * FROM " +
      table("cloudflare_reports", name) +
      " WHERE datetimeMinute >= " +
      since;
  } else if (q.source === "stream") {
    const day = dateKey(now).replaceAll("-", "");
    const daily = "events_" + day;
    const name = tables.has(daily) ? daily : "events_intraday_" + day;
    if (!tables.has(name)) throw new WaitingForExport();
    source =
      "SELECT TIMESTAMP_MICROS(event_timestamp) t,event_name event,user_pseudo_id,COALESCE(REGEXP_EXTRACT((SELECT value.string_value FROM UNNEST(event_params) WHERE key='page_location' LIMIT 1),r'^https?://[^/]+(/[^?#]*)'),'(not set)') path,1 n FROM " +
      table("analytics_" + c.property, name) +
      " WHERE device.web_info.hostname=" +
      param("host", c.host);
  } else {
    const people = q.source === "audience",
      channels = q.source === "channels",
      player = q.measure === "players";
    const name = people
      ? player
        ? q.path
          ? "daily_events"
          : "daily_players"
        : q.path
          ? "daily_games"
          : "daily_users"
      : channels
        ? "daily_sources"
        : "minute_events";
    const ts =
      people || channels
        ? "TIMESTAMP(start_date,'Asia/Tokyo')"
        : "PARSE_TIMESTAMP('%Y%m%d%H%M',dateHourMinute,'Asia/Tokyo')";
    const dims = people
      ? (player ? "totalUsers" : "activeUsers") + " n"
      : "eventName event,pagePath path,eventCount n" +
        (channels
          ? ",sessionDefaultChannelGroup channel,sessionSourceMedium source,sessionCampaignName campaign"
          : "");
    source =
      "SELECT " +
      ts +
      " t," +
      dims +
      " FROM " +
      table("analytics_reports", name) +
      (live
        ? " WHERE start_date < DATE(" + param("first", c.first) + ")"
        : " WHERE TRUE");
    if (people && q.path)
      source +=
        " AND pagePath=" +
        param("path", q.path) +
        (player ? " AND eventName='level_start'" : "");
    if (live) {
      const eventTable = table("analytics_" + c.property, "events_2*");
      const columns = people
        ? "TIMESTAMP(PARSE_DATE('%Y%m%d',event_date),'Asia/Tokyo') t,COUNT(DISTINCT user_pseudo_id) n"
        : `TIMESTAMP_MICROS(event_timestamp) t,event_name event,COALESCE(REGEXP_EXTRACT((SELECT value.string_value FROM UNNEST(event_params) WHERE key='page_location' LIMIT 1),r'^https?://[^/]+(/[^?#]*)'),'(not set)') path,1 n` +
          (channels
            ? ",session_traffic_source_last_click.cross_channel_campaign.default_channel_group channel,CONCAT(session_traffic_source_last_click.cross_channel_campaign.source,' / ',session_traffic_source_last_click.cross_channel_campaign.medium) source,session_traffic_source_last_click.cross_channel_campaign.campaign_name campaign"
            : "");
      source +=
        " UNION ALL SELECT " +
        columns +
        " FROM " +
        eventTable +
        " WHERE _TABLE_SUFFIX BETWEEN SUBSTR(GREATEST(" +
        time +
        ",REPLACE(@first,'-','')),2) AND SUBSTR(FORMAT_DATE('%Y%m%d',CURRENT_DATE('Asia/Tokyo')),2) AND device.web_info.hostname=" +
        param("host", c.host) +
        (people
          ? (player ? " AND event_name='level_start'" : " AND is_active_user") +
            (q.path
              ? " AND REGEXP_EXTRACT((SELECT value.string_value FROM UNNEST(event_params) WHERE key='page_location' LIMIT 1),r'^https?://[^/]+(/[^?#]*)')=@path"
              : "") +
            " GROUP BY 1"
          : "");
    }
  }
  const path = ga ? "path" : "clientRequestPath";
  const dimension = {
    time: clock[q.grain],
    path,
    country: "clientCountryName",
    device: "clientDeviceType",
    status: "CAST(edgeResponseStatus AS STRING)",
    browser: "userAgentBrowser",
    cache: "cacheStatus",
    event: "event",
    source: "source",
    campaign: "campaign",
    channel: "channel",
  }[q.group];
  if (q.path && q.source !== "audience")
    filters.push(path + "=" + param("path", q.path));
  if (q.country)
    filters.push("clientCountryName=" + param("country", q.country));
  if (q.channel) filters.push("channel=" + param("channel", q.channel));
  if (q.event) {
    param("event", q.event);
    filters.push(
      q.measure === "ratio"
        ? "event IN (@event," + param("denominator", q.denominator) + ")"
        : "event=@event",
    );
  }
  const label = q.total
    ? "'期間全体'"
    : "COALESCE(" + dimension + ",'(not set)')";
  const order =
    q.group === "time" ? "label" : "value DESC,label LIMIT " + q.limit;
  const query =
    "WITH base AS (" +
    source +
    "), summary AS (SELECT " +
    label +
    " label," +
    measures[q.measure] +
    " AS value,MAX(t) last_seen FROM base WHERE t >= " +
    since +
    filters.map((x) => " AND " + x).join("") +
    " GROUP BY 1) SELECT label,value,FORMAT_TIMESTAMP('%F %H:%M',MAX(last_seen) OVER(),'Asia/Tokyo') FROM summary ORDER BY " +
    order;
  return {
    query,
    useLegacySql: false,
    location: "asia-northeast1",
    maximumBytesBilled: "536870912",
    timeoutMs: 20000,
    maxResults: 721,
    parameterMode: "NAMED",
    queryParameters: Object.entries(params).map(([name, value]) => ({
      name,
      parameterType: { type: "STRING" },
      parameterValue: { value },
    })),
  };
}
const response = z.object({
  jobComplete: z.literal(true),
  totalRows: z.coerce.number(),
  totalBytesProcessed: z.coerce.number(),
  rows: z
    .array(
      z.object({
        f: z.tuple([
          z.object({ v: z.string() }),
          z.object({ v: z.coerce.number().nullable() }),
          z.object({ v: z.string() }),
        ]),
      }),
    )
    .default([]),
});
export async function bigQueryToken(cfg: { email: string; key: string }) {
  const aud = "https://oauth2.googleapis.com/token";
  const assertion = await new SignJWT({
    scope: "https://www.googleapis.com/auth/bigquery",
  })
    .setProtectedHeader({ alg: "RS256" })
    .setIssuer(cfg.email)
    .setAudience(aud)
    .setIssuedAt()
    .setExpirationTime("5m")
    .sign(await importPKCS8(cfg.key, "RS256"));
  const token = z.object({ access_token: z.string() }).parse(
    await post(
      aud,
      new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
        assertion,
      }),
    ),
  ).access_token;
  return token;
}
export async function warehouse(raw: string) {
  const cfg = credential.parse(JSON.parse(raw));
  const token = await bigQueryToken(cfg);
  const base =
    "https://bigquery.googleapis.com/bigquery/v2/projects/" + cfg.project;
  async function execute(
    q: QuerySpec,
    tables: ReadonlySet<string>,
  ): Promise<ReturnType<typeof decode>> {
    const res = await fetch(base + "/queries", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(buildQuery(cfg, q, tables)),
      signal: AbortSignal.timeout(28000),
    });
    const json: unknown = await res.json();
    if (!res.ok) throw Error("BigQuery HTTP " + res.status);
    return decode(json);
  }
  async function exported(
    page = "",
    tables = new Set<string>(),
  ): Promise<Set<string>> {
    const res = await fetch(
      base +
        "/datasets/analytics_" +
        cfg.property +
        "/tables?maxResults=1000&fields=tables(tableReference(tableId)),nextPageToken" +
        (page ? "&pageToken=" + encodeURIComponent(page) : ""),
      {
        headers: { Authorization: "Bearer " + token },
        signal: AbortSignal.timeout(10000),
      },
    );
    if (res.status === 404) return tables;
    if (!res.ok) throw Error("Metadata HTTP " + res.status);
    const input: unknown = await res.json();
    const list = z
      .object({
        tables: z
          .array(
            z.object({ tableReference: z.object({ tableId: z.string() }) }),
          )
          .default([]),
        nextPageToken: z.string().optional(),
      })
      .parse(input);
    for (const t of list.tables) tables.add(t.tableReference.tableId);
    return list.nextPageToken ? exported(list.nextPageToken, tables) : tables;
  }
  let live: Promise<Set<string>> | undefined;
  return async (q: QuerySpec | string) =>
    typeof q === "string"
      ? bigQueryChart(cfg, token, q)
      : execute(
          q,
          q.source === "traffic" || q.source === "html"
            ? new Set<string>()
            : await (live ??= exported()),
        );
}
function decode(json: unknown) {
  const result = response.parse(json);
  if (result.totalRows !== result.rows.length) throw Error("Incomplete result");
  return {
    data: points.parse(
      result.rows.map(({ f }) => ({ label: f[0].v, value: f[1].v })),
    ),
    through: result.rows[0]?.f[2].v ?? null,
    bytes: result.totalBytesProcessed,
  };
}

const checkedSelect = z.object({
  statistics: z.object({
    query: z.object({
      statementType: z.literal("SELECT"),
      referencedRoutines: z.array(z.unknown()).max(0).optional(),
      referencedTables: z
        .array(
          z.object({
            projectId: z.string(),
            datasetId: z.string(),
            tableId: z.string(),
          }),
        )
        .default([]),
      schema: z.object({
        fields: z
          .array(z.object({ type: z.string(), mode: z.string().optional() }))
          .min(1)
          .max(2),
      }),
    }),
  }),
});
const customOutput = z.object({
  jobComplete: z.literal(true),
  totalRows: z.coerce.number(),
  totalBytesProcessed: z.coerce.number(),
  rows: z
    .array(z.object({ f: z.array(z.object({ v: z.string().nullable() })) }))
    .default([]),
});
export async function bigQueryChart(
  cfg: Pick<Config, "project" | "property">,
  token: string,
  input: string,
) {
  const query = {
    query: chartSelect(
      input.replaceAll("{{ga4}}", "analytics_" + cfg.property),
    ),
    useLegacySql: false,
    maximumBytesBilled: "536870912",
  };
  const location = "asia-northeast1";
  async function send(path: string, body: unknown) {
    const res = await fetch(
      "https://bigquery.googleapis.com/bigquery/v2/projects/" +
        cfg.project +
        path,
      {
        method: "POST",
        headers: {
          Authorization: "Bearer " + token,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
        redirect: "manual",
        signal: AbortSignal.timeout(28000),
      },
    );
    if (res.status >= 300 && res.status < 400)
      throw new ChartError("BigQuery が転送を要求したため中止しました。");
    const value: unknown = await res.json();
    if (!res.ok) {
      const issue = z
        .object({
          error: z.object({
            errors: z.array(
              z.object({ reason: z.string(), message: z.string() }),
            ),
          }),
        })
        .safeParse(value);
      const first = issue.success ? issue.data.error.errors[0] : undefined;
      throw new ChartError(
        first?.reason === "invalidQuery"
          ? first.message.slice(0, 400)
          : "BigQuery のテーブル名、権限、処理上限を確認してください。",
      );
    }
    return value;
  }
  // 判定と実行で同じクエリを使う。BigQuery が SELECT と判定できない場合は実行しない。
  const checked = checkedSelect.safeParse(
    await send("/jobs", {
      jobReference: {
        projectId: cfg.project,
        jobId: crypto.randomUUID(),
        location,
      },
      configuration: { dryRun: true, query },
    }),
  );
  if (!checked.success)
    throw new ChartError(
      "読み取り専用の SELECT で 1〜2 列を返してください。ルーチンは使用できません。",
    );
  const { referencedTables, schema } = checked.data.statistics.query;
  if (
    referencedTables.some(
      (t) =>
        t.projectId !== cfg.project ||
        !(
          ["analytics_reports", "cloudflare_reports"].includes(t.datasetId) ||
          (t.datasetId === "analytics_" + cfg.property &&
            t.tableId.startsWith("events_"))
        ),
    )
  )
    throw new ChartError("この BI に接続したデータセットだけを参照できます。");
  if (
    schema.fields.some((f) => f.mode === "REPEATED") ||
    schema.fields
      .slice(-1)
      .some(
        (f) =>
          ![
            "FLOAT",
            "FLOAT64",
            "INTEGER",
            "INT64",
            "NUMERIC",
            "BIGNUMERIC",
          ].includes(f.type),
      )
  )
    throw new ChartError("最後の列には数値を指定してください。");
  const result = customOutput.parse(
    await send("/queries", {
      ...query,
      location,
      maxResults: 721,
      timeoutMs: 20000,
    }),
  );
  if (result.totalRows !== result.rows.length)
    throw new ChartError("結果が大きすぎます。集計範囲を絞ってください。");
  return {
    data: chartPoints(result.rows.map((r) => r.f.map((c) => c.v))),
    through: null,
    bytes: result.totalBytesProcessed,
  };
}
