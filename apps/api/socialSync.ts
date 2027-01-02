import {
  changeSocial,
  dueSocial,
  configureSocial,
  type SocialAccount,
  type SocialPost,
} from "@business-console/db";
import type { Bindings } from "./app.ts";
import { xAccess } from "./xConnection.ts";
import { bufferKey } from "./socialAuth.ts";
import { reservation } from "./buffer.ts";
import { nextRead, ReadError, readX } from "./xMetrics.ts";

const minute = 60000;
function retry(p: SocialPost, now: number) {
  const failures = p.failures + 1;
  return {
    failures,
    next:
      failures >= 8
        ? null
        : now + minute * Math.min(5 * 2 ** (failures - 1), 360),
  };
}
async function confirm(
  env: Bindings,
  a: SocialAccount,
  p: SocialPost,
  now: number,
) {
  if (!p.bufferId) throw Error("Missing reservation");
  const result = await reservation(await bufferKey(env, a), a, p.bufferId);
  if (result.status === "failed")
    return changeSocial(env.DB, p, { status: "failed", next: null });
  const id = result.externalLink?.match(
    /^https:\/\/(?:www\.)?(?:x|twitter)\.com\/(?:[^/]+|i\/web)\/status\/(\d{1,20})(?:[?#/]|$)/i,
  )?.[1];
  if (result.status === "sent" && result.sentAt && id) {
    return changeSocial(env.DB, p, {
      status: "published",
      post_id: id,
      published: Date.parse(result.sentAt),
      failures: 0,
      next: a.collect ? now + 10 * minute : now,
    });
  }
  const later =
    result.dueAt && Date.parse(result.dueAt) > now
      ? Date.parse(result.dueAt)
      : null;
  if (result.status === "scheduled" && later)
    return changeSocial(env.DB, p, {
      next: later,
      scheduled: later,
      failures: 0,
    });
  throw Error("Pending confirmation");
}
export async function observe(
  env: Bindings,
  a: SocialAccount,
  p: SocialPost,
  now: number,
  access: () => Promise<string> = () => xAccess(env, a),
) {
  if (!p.post_id) throw Error("Missing X ID");
  let reading;
  try {
    reading = await readX(await access(), a.user, p.post_id, p.published, now);
  } catch (error) {
    const reason = error instanceof ReadError ? error.message : "X 取得失敗";
    const stop = [
      "X 再認証が必要です",
      "X HTTP 401",
      "X HTTP 402",
      "X HTTP 403",
    ].includes(reason);
    if (stop) await configureSocial(env.DB, a.account, { collect: false });
    const backoff = retry(p, now);
    return changeSocial(
      env.DB,
      p,
      { ...backoff, next: stop ? now + minute * 30 : backoff.next },
      { at: Date.now(), metrics: null, error: reason },
    );
  }
  const at = Date.now();
  return changeSocial(
    env.DB,
    p,
    {
      status: "published",
      text: p.text || reading.text,
      published: reading.published,
      next: nextRead(reading.published, at),
      failures: 0,
    },
    { at, metrics: reading.metrics, error: null },
  );
}
async function syncPost(
  env: Bindings,
  a: SocialAccount,
  row: SocialPost,
  now: number,
  access: () => Promise<string>,
) {
  if (row.status === "submitting" || row.status === "canceling") {
    await changeSocial(env.DB, row, {
      status: row.bufferId ? "unconfirmed" : "unknown",
      next: null,
    });
    return;
  }
  const p = await changeSocial(env.DB, row, { next: now + 10 * minute });
  if (!p) return;
  if (p.status === "scheduled") {
    let updated;
    try {
      updated = await confirm(env, a, p, now);
    } catch {
      const backoff = retry(p, now);
      await changeSocial(env.DB, p, {
        ...backoff,
        status: backoff.next ? "scheduled" : "unconfirmed",
      });
      return;
    }
    if (updated?.status === "published" && a.collect) {
      await observe(env, a, updated, now, access);
    }
  } else if (a.collect) await observe(env, a, p, now, access);
}
export async function syncSocial(env: Bindings, now = Date.now()) {
  if (!env.SOCIAL_KEY) return;
  const rows = await dueSocial(env.DB, now);
  const tokens = new Map<string, Promise<string>>();
  function access(a: SocialAccount) {
    const pending = tokens.get(a.account);
    if (pending) return pending;
    const token = xAccess(env, a);
    tokens.set(a.account, token);
    return token;
  }
  const results = await Promise.allSettled(
    rows.map(({ post, account }) =>
      syncPost(env, account, post, now, () => access(account)),
    ),
  );
  if (results.some((r) => r.status === "rejected"))
    throw Error("Social sync failed");
}
