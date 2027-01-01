import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import {
  alias,
  binding,
  key,
  maxVideo,
  permission,
  postKey,
  publication,
  schedule,
  track,
  xAuth,
} from "@business-console/contracts/social";
import {
  bindSocial,
  changeSocial,
  configureSocial,
  connections,
  findSocial,
  reserveSocial,
  socialAccount,
  socialDetail,
  socialList,
  socialUsage,
  type SocialAccount,
  type SocialPost,
} from "@business-console/db";
import {
  channels,
  verifyChannel,
  createReservation,
  cancelReservation,
  reservation,
  uploadVideo,
} from "./buffer.ts";
import { bufferKey, protect } from "./socialAuth.ts";
import { observe } from "./socialSync.ts";
import type { Bindings } from "./app.ts";
type Env = { Bindings: Bindings };
function router() {
  const app = new Hono<Env>();
  app.onError((error, c) => {
    if (error instanceof z.ZodError || error instanceof SyntaxError)
      return c.body(null, 400);
    return c.body(null, 502);
  });
  return app;
}
export const settings = router();
for (const path of [
  "/channels",
  "/bind",
  "/permissions",
  "/x",
  "/track",
  "/retry",
  "/observe",
])
  settings.use(path, bodyLimit({ maxSize: 65536 }));
settings.post("/channels", async (c) => {
  const raw: unknown = await c.req.json();
  const { token } = z.strictObject({ token: key }).parse(raw);
  return c.json(await channels(token));
});
settings.post("/bind", async (c) => {
  const raw: unknown = await c.req.json();
  const { token, ...row } = binding.parse(raw);
  if (!c.env.SOCIAL_KEY) return c.body(null, 503);
  if (row.expires <= new Date().toISOString().slice(0, 10))
    return c.body(null, 400);
  const current = (await channels(token, row.organization)).find(
    (ch) => ch.channel === row.channel && ch.user === row.user,
  );
  if (!current) return c.body(null, 409);
  const credential = await protect(c.env, row.account, "buffer", token);
  const saved = await bindSocial(c.env.DB, { ...row, ...current, credential });
  return saved ? c.json(saved) : c.body(null, 409);
});
settings.post("/permissions", async (c) => {
  const raw: unknown = await c.req.json();
  const { account, ...values } = permission.parse(raw);
  const row = await socialAccount(c.env.DB, account);
  if (!row || (!row.xCredential && values.collect)) return c.body(null, 409);
  await configureSocial(c.env.DB, account, values);
  return c.json({ account });
});
settings.post("/x", async (c) => {
  const raw: unknown = await c.req.json();
  const { account, auth } = z
    .strictObject({ account: alias, auth: xAuth.nullable() })
    .parse(raw);
  const a = await socialAccount(c.env.DB, account);
  if (!a || (auth && !auth.token.startsWith(a.user + "-")))
    return c.body(null, 409);
  await configureSocial(c.env.DB, account, {
    xCredential: auth ? await protect(c.env, account, "x", auth) : null,
    collect: false,
  });
  return c.json({ account });
});
settings.get("/usage", async (c) => {
  const now = new Date();
  return c.json(
    await socialUsage(
      c.env.DB,
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1),
    ),
  );
});
settings.post("/track", async (c) => {
  const raw: unknown = await c.req.json();
  const input = track.parse(raw);
  const a = await socialAccount(c.env.DB, input.account);
  if (!a?.xCredential) return c.body(null, 409);
  const now = Date.now();
  const previous = await findSocial(c.env.DB, input);
  if (
    previous &&
    previous.status !== "unknown" &&
    previous.status !== "unconfirmed"
  )
    return c.body(null, 409);
  const row = previous
    ? await changeSocial(c.env.DB, previous, {
        status: "checking",
        post_id: input.post_id,
        next: now + 600000,
        failures: 0,
      })
    : await reserveSocial(c.env.DB, {
        ...input,
        id: crypto.randomUUID(),
        created: now,
        status: "checking",
        text: "",
        metadata: {},
        fingerprint: "manual",
        next: now + 600000,
      });
  if (!row) return c.body(null, 409);
  const result = await observe(c.env, a, row, now);
  if (!result) return c.body(null, 409);
  return c.json(await socialDetail(c.env.DB, result));
});
settings.post("/retry", async (c) => {
  const raw: unknown = await c.req.json();
  const input = postKey.parse(raw);
  const row = await findSocial(c.env.DB, input);
  if (!row || row.next !== null) return c.body(null, 409);
  if (row.status === "unconfirmed" && row.bufferId) {
    await changeSocial(c.env.DB, row, {
      status: "scheduled",
      failures: 0,
      next: Date.now(),
    });
  } else return c.body(null, 409);
  return c.json(input);
});
settings.post("/observe", async (c) => {
  const raw: unknown = await c.req.json();
  const input = postKey.parse(raw);
  const a = await socialAccount(c.env.DB, input.account);
  const row = await findSocial(c.env.DB, input);
  if (!a?.xCredential || !row?.post_id || (a.collect && row.next !== null))
    return c.body(null, 409);
  const now = Date.now();
  const claimed = await changeSocial(c.env.DB, row, {
    next: now + 600000,
    failures: 0,
  });
  if (!claimed) return c.body(null, 409);
  const observed = await observe(c.env, a, claimed, now);
  if (!observed) return c.body(null, 409);
  return c.json(await socialDetail(c.env.DB, observed));
});
export function trackingUrl(original: string, id: string) {
  const url = new URL(original);
  const params = url.searchParams;
  params.set("utm_source", "x");
  params.set("utm_medium", "social");
  if (!params.has("utm_campaign")) params.set("utm_campaign", "publication");
  params.set("utm_content", id);
  return url.href;
}
async function fingerprint(input: unknown, file: File | undefined) {
  const digest = async (data: ArrayBuffer) =>
    Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", data)))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  const video = file ? await digest(await file.arrayBuffer()) : null;
  return digest(
    new TextEncoder().encode(JSON.stringify([input, video])).buffer,
  );
}
async function permitted(env: Bindings, account: string, publisher: boolean) {
  const a = await socialAccount(env.DB, account);
  return !publisher || a?.publish ? a : undefined;
}
async function attempt(
  env: Bindings,
  a: SocialAccount,
  row: SocialPost,
  dueAt: string,
  file: File | undefined,
) {
  let submitted = false;
  try {
    const token = await bufferKey(env, a);
    if (!(await verifyChannel(token, a))) throw Error("Channel");
    const video = file
      ? await uploadVideo(token, a.organization, file)
      : undefined;
    if (Date.parse(dueAt) <= Date.now() + 60000) throw Error("Too late");
    submitted = true;
    const bufferId = await createReservation(token, a, row.text, dueAt, video);
    return await changeSocial(
      env.DB,
      row,
      bufferId
        ? { status: "scheduled", bufferId, next: row.scheduled }
        : { status: "failed", next: null },
    );
  } catch {
    return changeSocial(env.DB, row, {
      status: submitted ? "unknown" : "failed",
      next: null,
    });
  }
}
export function social(publisher: boolean) {
  const app = router();
  app.get("/accounts", async (c) => {
    const rows = await connections(c.env.DB, publisher);
    return c.json(
      publisher ? rows.map(({ account, name }) => ({ account, name })) : rows,
    );
  });
  app.get("/posts", async (c) => {
    const { account, offset } = z
      .object({
        account: alias,
        offset: z.coerce.number().int().min(0).default(0),
      })
      .parse(c.req.query());
    if (!(await permitted(c.env, account, publisher))) return c.body(null, 403);
    return c.json(await socialList(c.env.DB, account, offset));
  });
  app.get("/detail", async (c) => {
    const input = postKey.parse(c.req.query());
    if (!(await permitted(c.env, input.account, publisher)))
      return c.body(null, 403);
    const row = await findSocial(c.env.DB, input);
    return row ? c.json(await socialDetail(c.env.DB, row)) : c.body(null, 404);
  });
  app.post("/schedule", bodyLimit({ maxSize: maxVideo + 65536 }), async (c) => {
    let raw: unknown, file: File | undefined;
    if (c.req.header("Content-Type")?.startsWith("multipart/form-data")) {
      const form = await c.req.formData();
      const video = form.get("video"),
        input = form.get("input");
      if (
        !(video instanceof File) ||
        video.type !== "video/mp4" ||
        video.size > maxVideo ||
        !video.size ||
        typeof input !== "string" ||
        input.length > 32000
      )
        return c.body(null, 400);
      raw = JSON.parse(input);
      file = video;
    } else {
      const body: unknown = await c.req.json();
      raw = body;
    }
    const input = schedule.parse(raw);
    if (JSON.stringify(input).length > 32000) return c.body(null, 413);
    const a = await permitted(c.env, input.account, publisher);
    if (!a) return c.body(null, 403);
    const now = Date.now(),
      scheduled = Date.parse(input.scheduled_at);
    const id = crypto.randomUUID();
    const url = trackingUrl(input.landing_url, id);
    const hash = await fingerprint(input, file);
    const existing = await findSocial(c.env.DB, input);
    if (existing)
      return existing.fingerprint === hash
        ? c.json((await socialDetail(c.env.DB, existing)).post)
        : c.body(null, 409);
    if (scheduled < now + 5 * 60000 || scheduled >= Date.parse(a.expires))
      return c.body(null, 400);
    const row = await reserveSocial(c.env.DB, {
      account: a.account,
      external_key: input.external_key,
      scheduled,
      id,
      url,
      created: now,
      text: input.text.replace("{{link}}", () => url),
      metadata: input.metadata ?? {},
      status: "submitting",
      fingerprint: hash,
      next: now + 600000,
    });
    if (!row) return c.body(null, 409);
    const result = await attempt(
      c.env,
      a,
      row,
      new Date(scheduled).toISOString(),
      file,
    );
    if (!result) return c.body(null, 409);
    return c.json(publication.parse({ ...result, latest: null }));
  });
  app.post("/cancel", bodyLimit({ maxSize: 2048 }), async (c) => {
    const raw: unknown = await c.req.json();
    const input = postKey.parse(raw);
    const a = await permitted(c.env, input.account, publisher);
    if (!a) return c.body(null, 403);
    const row = await findSocial(c.env.DB, input);
    if (!row?.bufferId || row.status !== "scheduled") return c.body(null, 409);
    const token = await bufferKey(c.env, a);
    const actual = await reservation(token, a, row.bufferId);
    if (
      actual.status !== "scheduled" ||
      !actual.dueAt ||
      Date.parse(actual.dueAt) < Date.now() + 120000
    )
      return c.body(null, 409);
    const locked = await changeSocial(c.env.DB, row, {
      status: "canceling",
      next: Date.now() + 600000,
    });
    if (!locked) return c.body(null, 409);
    const canceled = await cancelReservation(token, row.bufferId).catch(
      () => false,
    );
    await changeSocial(c.env.DB, locked, {
      status: canceled ? "canceled" : "unconfirmed",
      next: null,
    });
    return canceled ? c.json({ status: "canceled" }) : c.body(null, 502);
  });
  return app;
}
