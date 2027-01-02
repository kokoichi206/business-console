import type { SeriesItem } from "@business-console/contracts/bi";

export const impressions = `WITH observations AS (
  SELECT at, impression_count - LAG(impression_count)
    OVER (PARTITION BY id ORDER BY at) AS delta
  FROM samples
  WHERE impression_count IS NOT NULL
)
SELECT strftime('%Y-%m-%d %H:00', at/1000, 'unixepoch', '+9 hours') AS hour,
  SUM(delta) AS impressions
FROM observations
WHERE at >= (unixepoch('now','+9 hours','start of day','-2 days','-9 hours') * 1000)
GROUP BY 1
ORDER BY 1`;

export const html = `SELECT
  FORMAT_TIMESTAMP('%F %H:00', datetimeMinute, 'Asia/Tokyo') AS hour,
  SUM(requests) AS requests
FROM cloudflare_reports.minute_html
WHERE datetimeMinute >= TIMESTAMP(
  DATE_SUB(CURRENT_DATE('Asia/Tokyo'), INTERVAL 2 DAY), 'Asia/Tokyo')
GROUP BY 1
ORDER BY 1`;

export const starts = `WITH hourly AS (
  SELECT _TABLE_SUFFIX AS part,
    FORMAT_TIMESTAMP('%F %H:00', TIMESTAMP_MICROS(event_timestamp), 'Asia/Tokyo') AS hour,
    COUNTIF(event_name = 'level_start') AS starts
  FROM \`{{ga4}}.events_*\`
  WHERE _TABLE_SUFFIX BETWEEN
    FORMAT_DATE('%Y%m%d', DATE_SUB(CURRENT_DATE('Asia/Tokyo'), INTERVAL 2 DAY))
    AND FORMAT_DATE('%Y%m%d', CURRENT_DATE('Asia/Tokyo'))
    OR _TABLE_SUFFIX = FORMAT_DATE('intraday_%Y%m%d', CURRENT_DATE('Asia/Tokyo'))
  GROUP BY 1, 2
)
SELECT hour, starts
FROM hourly
QUALIFY ROW_NUMBER() OVER (PARTITION BY hour ORDER BY part) = 1
ORDER BY 1`;

export const comparison: SeriesItem[] = [
  { name: "X 表示増分", source: "d1", sql: impressions, axis: "left" },
  { name: "GA4 プレイ開始", source: "bigquery", sql: starts, axis: "right" },
  { name: "Cloudflare HTML 配信", source: "bigquery", sql: html, axis: "left" },
];
