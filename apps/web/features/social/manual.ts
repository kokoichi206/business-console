import {
  counts,
  manualRecord,
  type ManualRecord,
  type Publication,
  type Sample,
} from "@business-console/contracts/social";
export async function loadManual(account: string) {
  const response = await fetch(
    "/api/bi/social-history?" + new URLSearchParams({ account }).toString(),
    { redirect: "error" },
  );
  if (!response.ok) throw Error("History unavailable");
  const raw: unknown = await response.json();
  return manualRecord.array().parse(raw);
}
export function historicalPosts(
  account: string,
  history: ManualRecord[],
  posts: Publication[],
) {
  const ids = new Set(posts.map((p) => p.post_id));
  const extra: Publication[] = [];
  for (const r of history) {
    if (ids.has(r.post_id)) continue;
    ids.add(r.post_id);
    extra.push({
      post_id: r.post_id,
      published: r.published,
      account,
      external_key: "~" + r.post_id,
      text: r.title ?? "過去の投稿 · " + r.post_id,
      status: "published",
      latest: null,
      metadata: {},
      next: null,
      scheduled: null,
      url: null,
    });
  }
  return extra;
}
export type Observation = Sample & {
  manual?: ManualRecord["source"];
  rounded?: string[];
};
export function mergeHistory(
  samples: Sample[],
  rows: ManualRecord[],
  id: string | null,
): Observation[] {
  const at = new Map<number, Observation>(samples.map((s) => [s.at, s]));
  for (const r of rows) {
    if (r.post_id !== id || r.resolution === "hour") continue;
    const previous = at.get(r.at);
    if (previous && !previous.manual && previous.metrics) continue;
    const values = Object.entries(r.values);
    const metrics = counts.parse({
      ...Object.fromEntries(values.map(([k, v]) => [k, v.value])),
      ...previous?.metrics,
    });
    at.set(r.at, {
      at: r.at,
      manual: previous?.manual ?? r.source,
      rounded: [
        ...(previous?.rounded ?? []),
        ...values.filter(([, v]) => v.precision === "rounded").map(([k]) => k),
      ],
      metrics: values.length || previous?.metrics ? metrics : null,
      error: values.length || previous?.metrics ? null : "手動観測で取得できず",
    });
  }
  return [...at.values()].sort((a, b) => a.at - b.at);
}
