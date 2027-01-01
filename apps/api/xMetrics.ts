import { z } from "zod";
import type { xAuth } from "@business-console/contracts/social";
import { counts, xId } from "@business-console/contracts/social";

const encode = (s: string) =>
  encodeURIComponent(s).replace(
    /[!'()*]/g,
    (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase(),
  );
const bytes = new TextEncoder();
export async function authorization(
  auth: z.infer<typeof xAuth>,
  url: URL,
  nonce: string,
  now: number,
) {
  const params = {
    oauth_consumer_key: auth.consumer,
    oauth_nonce: nonce,
    oauth_signature_method: "HMAC-SHA1",
    oauth_timestamp: String(Math.floor(now / 1000)),
    oauth_token: auth.token,
    oauth_version: "1.0",
  };
  const values = [...url.searchParams, ...Object.entries(params)]
    .map(([k, v]) => encode(k) + "=" + encode(v))
    .sort()
    .join("&");
  const message = ["GET", url.origin + url.pathname, values]
    .map(encode)
    .join("&");
  const key = await crypto.subtle.importKey(
    "raw",
    bytes.encode(encode(auth.consumerSecret) + "&" + encode(auth.tokenSecret)),
    { name: "HMAC", hash: "SHA-1" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    bytes.encode(message),
  );
  const oauth_signature = btoa(
    String.fromCharCode(...new Uint8Array(signature)),
  );
  return (
    "OAuth " +
    Object.entries({ ...params, oauth_signature })
      .map(([k, v]) => k + '="' + encode(v) + '"')
      .join(", ")
  );
}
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
  auth: z.infer<typeof xAuth>,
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
      Authorization: await authorization(auth, url, crypto.randomUUID(), now),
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
