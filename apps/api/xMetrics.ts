import { z } from "zod";
import { counts, xId } from "@business-console/contracts/social";

const minute = 60000,
  day = 1440 * minute;
export function nextRead(published: number, now: number) {
  const elapsed = now - published;
  for (const [until, step] of [
    [1, 5],
    [3, 30],
    [7, 180],
  ] as const) {
    if (elapsed < until * day)
      return Math.min(
        published + until * day,
        published + (Math.floor(elapsed / (step * minute)) + 1) * step * minute,
      );
  }
  for (const days of [14, 29, 30, 90])
    if (elapsed < days * day) return published + days * day;
  return null;
}
export class ReadError extends Error {}
export async function readX(
  token: string,
  user: string,
  id: string,
  published: number | null,
  now: number,
) {
  const url = new URL("https://api.x.com/2/users/" + user + "/tweets");
  // 課金対象に隣の投稿を含めないよう、両端を含まない ID 範囲で指定する。
  url.searchParams.set("since_id", String(BigInt(id) - 1n));
  url.searchParams.set("until_id", String(BigInt(id) + 1n));
  url.searchParams.set("max_results", "5");
  const created = published ?? Number(BigInt(id) >> 22n) + 1288834974657;
  const fields = "author_id,created_at,public_metrics";
  url.searchParams.set(
    "tweet.fields",
    now - created < 30 * day ? fields + ",non_public_metrics" : fields,
  );
  const response = await fetch(url, {
    headers: {
      Authorization: "Bearer " + token,
    },
    redirect: "manual",
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new ReadError("X HTTP " + response.status);
  const raw: unknown = await response.json();
  const result = z
    .object({
      data: z
        .array(
          z.object({
            id: xId,
            author_id: xId,
            text: z.string(),
            created_at: z.iso.datetime({ offset: true }),
            public_metrics: counts,
            non_public_metrics: counts.optional(),
          }),
        )
        .optional(),
    })
    .parse(raw);
  const post = result.data?.find(
    (row) => row.id === id && row.author_id === user,
  );
  if (!post) throw new ReadError("投稿を確認できません");
  return {
    text: post.text,
    published: Date.parse(post.created_at),
    metrics: { ...post.non_public_metrics, ...post.public_metrics },
  };
}
