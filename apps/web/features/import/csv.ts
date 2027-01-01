import { z } from "zod";
import {
  dateKey,
  jstMidnight,
  shifted,
} from "@business-console/contracts/time";
import Papa from "papaparse";
import {
  publication,
  key,
  type Publication,
} from "@business-console/contracts/publications";
export function rows(csv: string) {
  const result = Papa.parse<Record<string, string>>(csv, {
    header: true,
    skipEmptyLines: "greedy",
  });
  if (
    result.errors.length ||
    !result.meta.fields?.includes("投稿 ID") ||
    !result.meta.fields.includes("媒体") ||
    (!result.meta.fields.includes("公開 URL") &&
      !result.meta.fields.includes("指標"))
  )
    throw new Error("公開記録か実績の CSV を選んでください");
  return result.data;
}
function timestamp(value: string | undefined) {
  if (!value || value.length === 10) return value;
  const local = value.replace(" ", "T");
  if (/(?:Z|[+-]\d\d:\d\d)$/u.test(local)) return local;
  return local + (local.length === 16 ? ":00" : "") + "+09:00";
}

export const gameMinute = z
  .templateLiteral([z.iso.date(), " ", z.iso.time({ precision: -1 })])
  .brand<"JstMinute">();
type JstMinute = z.infer<typeof gameMinute>;

export function readCsv(files: string[], existing: Publication[]) {
  const data = files.flatMap(rows);
  const posts = new Map<string, Publication>();
  const prior = new Map(existing.map((p) => [key(p), p]));
  const games = new Map<string, Map<JstMinute, number>>();
  let skipped = 0;
  for (const r of data) {
    if (r["状態"] !== "公開") continue;
    const result = publication.safeParse({
      channel: r["媒体"],
      target: r["アカウント"],
      id: r["投稿 ID"],
      published: timestamp(r["公開日時"]),
      url: r["公開 URL"],
      metrics: [],
    });
    if (!result.success) {
      skipped++;
      continue;
    }
    posts.set(key(result.data), result.data);
  }
  for (const r of data) {
    if (r["媒体"] === "GA4" && r["指標"] === "level_start イベント数") {
      const game = r["備考"]?.match(/^(\/[a-z\d/-]+)。/u)?.[1];
      const at = gameMinute.safeParse(r["確認日時"]);
      if (
        !game ||
        !at.success ||
        r["集計対象期間"] !== at.data.split(" ")[0] + " JST" ||
        !/^\d+$/u.test(r["値"] ?? "")
      ) {
        skipped++;
        continue;
      }
      const series = games.get(game) ?? new Map<JstMinute, number>();
      series.set(at.data, Number(r["値"]));
      games.set(game, series);
    }
    if (r["累計または期間値"] !== "累計" || !r["投稿 ID"] || !r["媒体"])
      continue;
    const id = key({ channel: r["媒体"], id: r["投稿 ID"] });
    const p = posts.get(id) ?? prior.get(id);
    if (!p) continue;
    const metric = publication.shape.metrics.element.safeParse({
      name: r["指標"],
      at: timestamp(r["確認日時"]),
      value: r["値"]?.trim() ? Number(r["値"]) : undefined,
      unit: r["単位"],
    });
    if (!metric.success) {
      skipped++;
      continue;
    }
    const target = posts.get(id) ?? { ...p, metrics: [] };
    const current = target.metrics.findIndex(
      (m) =>
        m.at === metric.data.at &&
        m.name === metric.data.name &&
        m.unit === metric.data.unit,
    );
    if (current === -1) target.metrics.push(metric.data);
    else target.metrics[current] = metric.data;
    posts.set(id, target);
  }
  return { posts: Array.from(posts.values()), games, skipped };
}
export type Games = ReturnType<typeof readCsv>["games"];
export function ranges(games: Games, hours: number) {
  return Array.from(games, ([name, history]) => {
    const points = [...history]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(
        ([time, count]) =>
          [new Date(time.replace(" ", "T") + ":00+09:00"), count] as const,
      );
    const last = points.at(-1);
    const values = [];
    if (last) {
      const midnight = jstMidnight(dateKey(last[0]));
      const start = shifted(last[0], -hours, "hour");
      for (const point of points)
        if (point[0] >= midnight && point[0] >= start) values.push(point);
    }
    const first = values[0];
    return {
      name,
      first,
      last,
      values,
      delta: first && last && first !== last ? last[1] - first[1] : null,
    };
  }).sort((a, b) => (b.delta ?? -Infinity) - (a.delta ?? -Infinity));
}
