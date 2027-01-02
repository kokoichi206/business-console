import { counts, manualMetrics } from "@business-console/contracts/social";
import {
  pendingHistory,
  markHistory,
  type ArchiveBatchRow,
} from "@business-console/db";
import { z } from "zod";
import type { Bindings } from "./app.ts";
import { bigQueryToken } from "./warehouse.ts";

const writer = z.object({
  project_id: z.string().regex(/^[a-z][a-z0-9-]+$/),
  client_email: z.email(),
  private_key: z.string(),
});
function encode(row: ArchiveBatchRow) {
  const input: unknown = row.cells ? JSON.parse(row.cells) : {};
  const fields =
    row.source === "x_api"
      ? Object.fromEntries(
          Object.entries(counts.parse(input)).map(([metric, value]) => [
            metric,
            {
              raw: String(value),
              value,
              precision: "exact",
              unit: [
                "like_count",
                "reply_count",
                "retweet_count",
                "quote_count",
                "bookmark_count",
              ].includes(metric)
                ? "件"
                : "回",
            },
          ]),
        )
      : manualMetrics.parse(input);
  const {
    account,
    post_id,
    source,
    resolution,
    body,
    url,
    at,
    published,
    imported,
  } = row;
  return {
    account,
    post_id,
    source,
    resolution,
    body,
    url,
    at,
    published,
    imported,
    metrics: Object.entries(fields).map(([metric, cell]) => ({
      metric,
      ...cell,
    })),
  };
}
export function archiveQuery(batch: ArchiveBatchRow[]) {
  const query = `MERGE social_reports.history AS target
 USING (SELECT 'X' platform,JSON_VALUE(r,'$.account') account,JSON_VALUE(r,'$.post_id') post_id,
 JSON_VALUE(r,'$.source') source,JSON_VALUE(r,'$.resolution') resolution,
 JSON_VALUE(r,'$.body') post_text,JSON_VALUE(r,'$.url') post_url,
 TIMESTAMP_MILLIS(INT64(r.at)) observed_at,TIMESTAMP_MILLIS(INT64(r.published)) published_at,
 TIMESTAMP_MILLIS(INT64(r.imported)) imported_at,
 ARRAY(SELECT AS STRUCT STRING(m.metric) metric,INT64(m.value) amount,STRING(m.raw) raw,STRING(m.precision) precision_kind,STRING(m.unit) unit FROM UNNEST(JSON_QUERY_ARRAY(r.metrics)) m) metrics
 FROM UNNEST(JSON_QUERY_ARRAY(PARSE_JSON(@batch))) r) AS incoming
 ON target.platform=incoming.platform AND target.account=incoming.account AND target.post_id=incoming.post_id AND target.source=incoming.source AND target.observed_at=incoming.observed_at AND target.resolution=incoming.resolution
 WHEN NOT MATCHED THEN INSERT ROW`;
  return {
    query,
    location: "asia-northeast1",
    useLegacySql: false,
    timeoutMs: 20000,
    maximumBytesBilled: "536870912",
    parameterMode: "NAMED",
    queryParameters: [
      {
        name: "batch",
        parameterType: { type: "STRING" },
        parameterValue: { value: JSON.stringify(batch.map(encode)) },
      },
    ],
  };
}
export async function archiveSocial(env: Bindings) {
  if (!env.SOCIAL_WRITER) return;
  const cfg = writer.parse(JSON.parse(env.SOCIAL_WRITER));
  let token: string | undefined;
  for (const kind of ["api", "manual"] as const) {
    for (let i = 0; i < 5; i++) {
      const batch = await pendingHistory(env.DB, kind);
      if (!batch.length) break;
      token ??= await bigQueryToken({
        email: cfg.client_email,
        key: cfg.private_key,
      });
      const res = await fetch(
        "https://bigquery.googleapis.com/bigquery/v2/projects/" +
          cfg.project_id +
          "/queries",
        {
          method: "POST",
          redirect: "manual",
          headers: {
            "Content-Type": "application/json",
            Authorization: "Bearer " + token,
          },
          body: JSON.stringify(archiveQuery(batch)),
          signal: AbortSignal.timeout(28000),
        },
      );
      if (!res.ok) throw Error("Social archive HTTP " + res.status);
      const raw: unknown = await res.json();
      z.object({
        jobComplete: z.literal(true),
        numDmlAffectedRows: z.string(),
      }).parse(raw);
      await markHistory(env.DB, kind, batch);
      if (batch.length < 200) break;
    }
  }
}
