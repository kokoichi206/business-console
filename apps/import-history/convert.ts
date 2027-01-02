import Papa from "papaparse";
import {
  alias,
  manualRecord,
  xId,
  type ManualRecord,
} from "@business-console/contracts/social";
import { z } from "zod";
const metricNames = new Map(
  Object.entries({
    impressions: "impression_count",
    likes: "like_count",
    いいね: "like_count",
    reposts: "retweet_count",
    replies: "reply_count",
    bookmarks: "bookmark_count",
    engagements: "engagements",
    "link clicks": "url_link_clicks",
    "profile visits": "profile_visits",
    views: "video_views",
    "unique views": "unique_views",
    "detail expands": "detail_expands",
  }),
);
function observed(raw: string) {
  const hour = /^(\d{4}-\d\d-\d\d) (\d\d) 時台$/.exec(raw);
  const iso = hour ? hour[1] + "T" + hour[2] + ":00" : raw.replace(" ", "T");
  const stamp = z.iso
    .datetime({ offset: true })
    .or(z.iso.datetime({ offset: true, precision: -1 }))
    .parse(/(Z|[+-]\d\d:\d\d)$/.test(iso) ? iso : iso + "+09:00");
  return {
    at: Date.parse(stamp),
    resolution: hour ? "hour" : /T\d\d:\d\d:/.test(iso) ? "instant" : "minute",
  } as const;
}
export function observations(csvs: string[], handle: string) {
  const rows = new Map<string, ManualRecord>();
  for (const csv of csvs) {
    const parsed = Papa.parse<Record<string, string>>(csv, {
      header: true,
      skipEmptyLines: true,
    });
    if (parsed.errors.length || !parsed.meta.fields?.includes("媒体"))
      throw Error("CSV の形式が不正です");
    for (const r of parsed.data) {
      if (
        r.媒体 !== "X" ||
        r.累計または期間値 !== "累計" ||
        r.指標 === "リンククリック率"
      )
        continue;
      const post_id = xId.parse(r["投稿 ID"]);
      const url = "https://x.com/" + handle + "/status/" + post_id;
      const source = r.出典 === url ? "x_public" : "x_analytics";
      if (source === "x_analytics" && r.出典 !== url + "/analytics")
        throw Error("出典の投稿先または投稿 ID が異なります");
      const when = observed(z.string().parse(r.確認日時));
      const published = Number(BigInt(post_id) >> 22n) + 1288834974657;
      const key = JSON.stringify([post_id, source, when]);
      const row: ManualRecord = rows.get(key) ?? {
        post_id,
        published,
        source,
        ...when,
        values: {},
      };
      rows.set(key, row);
      const metric = metricNames.get(z.string().parse(r.指標).toLowerCase());
      if (!metric) throw Error("未定義の指標です");
      if (r.値 === "") continue;
      const raw = z.string().regex(/^\d+$/).parse(r.値);
      const value = Number(raw);
      const notes = r.備考 ?? "";
      const rounded = [...notes.matchAll(/(\d+(?:\.\d+)?)K/g)].find(
        (m) => Number(m[1]) * 1000 === value,
      );
      if (!rounded && /概算|概数|丸め/.test(notes))
        throw Error("概算値の原表記を確認してください");
      const cell = {
        raw: rounded?.[0] ?? raw,
        value,
        precision: rounded ? "rounded" : "exact",
        unit: z.string().min(1).parse(r.単位),
      } as const;
      if (
        row.values[metric] &&
        JSON.stringify(row.values[metric]) !== JSON.stringify(cell)
      )
        throw Error("同じ観測の指標値が競合しています");
      row.values[metric] = cell;
    }
  }
  if (!rows.size) throw Error("対象の観測がありません");
  return [...rows.values()].map((r) => manualRecord.parse(r));
}
const quote = (s: string) => "'" + s.replaceAll("'", "''") + "'";
export function importSql(account: string, rows: ManualRecord[]) {
  const owner = quote(alias.parse(account));
  return rows
    .map((r) => {
      const cells = JSON.stringify(
        Object.fromEntries(
          Object.entries(r.values).sort(([a], [b]) => a.localeCompare(b)),
        ),
      );
      return (
        "INSERT INTO social_manual(account,post_id,title,published,at,source,resolution,valuesJson,imported) VALUES(" +
        [
          owner,
          quote(r.post_id),
          r.title ? quote(r.title) : "NULL",
          r.published,
          r.at,
          quote(r.source),
          quote(r.resolution),
          quote(cells),
          "unixepoch()*1000",
        ].join(",") +
        ") ON CONFLICT DO UPDATE SET valuesJson=CASE WHEN valuesJson=excluded.valuesJson AND published=excluded.published AND title IS excluded.title THEN valuesJson ELSE NULL END;"
      );
    })
    .join("\n");
}
