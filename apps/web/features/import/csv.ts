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
function timestamp(date: string | undefined) {
  if (!date || date.length === 10) return date;
  return date.replace(" ", "T") + (date.length === 16 ? ":00" : "") + "+09:00";
}
export function readCsv(files: string[], existing: Publication[]) {
  const data = files.flatMap(rows);
  const posts = new Map<string, Publication>();
  const prior = new Map(existing.map((p) => [key(p), p]));
  const games = new Map<string, Map<string, number>>();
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
      const at = r["確認日時"];
      if (
        !game ||
        !at ||
        r["集計対象期間"] !== at.slice(0, 10) + " JST" ||
        !/^\d{4}-\d\d-\d\d \d\d:\d\d$/u.test(at) ||
        !/^\d+$/u.test(r["値"] ?? "")
      )
        continue;
      const series = games.get(game) ?? new Map<string, number>();
      series.set(at, Number(r["値"]));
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
    if (!posts.has(id)) posts.set(id, { ...p, metrics: [] });
    posts.get(id)?.metrics.push(metric.data);
  }
  return { posts: Array.from(posts.values()), games, skipped };
}
export type Games = ReturnType<typeof readCsv>["games"];
export function ranges(games: Games, hours: number) {
  return Array.from(games, ([name, history]) => {
    const points = [...history].sort(([a], [b]) => a.localeCompare(b));
    const last = points.at(-1);
    const time = (s: string) => Date.parse(s.replace(" ", "T") + ":00+09:00");
    const values = last
      ? points.filter(
          ([t]) =>
            t.slice(0, 10) === last[0].slice(0, 10) &&
            time(last[0]) - time(t) <= hours * 3600000,
        )
      : [];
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
