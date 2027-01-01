import { z } from "zod";
import { Hono } from "hono";
import { getCookie, setCookie, deleteCookie } from "hono/cookie";
import { EncryptJWT, jwtDecrypt, base64url } from "jose";
import {
  accountKey,
  videoPeriod,
  videoWindow,
  videoId,
  service,
  type Service,
  type AccountKey,
} from "@business-console/contracts/google";
import {
  connectGoogle,
  disconnectGoogle,
  googleReports,
  googleSources,
  videoSource,
  recordGoogleSync,
  type GoogleSource,
} from "@business-console/db";
import { comparePublished, retentionByVideo } from "./youtube.ts";
import { availableAccounts, fetchReport } from "./googleReports.ts";
import type { Bindings } from "./app.ts";
import { post } from "./analytics.ts";

const settings = z.object({
  clientId: z.string().min(1),
  clientSecret: z.string().min(1),
  key: z
    .string()
    .transform((v) => base64url.decode(v))
    .pipe(z.instanceof(Uint8Array).refine((v) => v.length === 32)),
});
type Settings = z.infer<typeof settings>;
const config = (env: Bindings) => settings.parse(JSON.parse(env.GOOGLE_OAUTH));
const scopes = {
  youtube: ["youtube.readonly", "yt-analytics.readonly"],
  adsense: ["adsense.readonly"],
};
const requested = (s: Service) =>
  scopes[s].map((name) => "https://www.googleapis.com/auth/" + name);
const callback = "/api/google/callback";
const cookie = "__Host-google-connect";
const options = {
  secure: true,
  httpOnly: true,
  sameSite: "Lax",
  path: "/",
  maxAge: 600,
} as const;
function seal(
  c: Settings,
  aud: string,
  values: Record<string, string>,
  temporary = false,
) {
  const jwt = new EncryptJWT(values)
    .setProtectedHeader({ alg: "dir", enc: "A256GCM" })
    .setAudience(aud);
  if (temporary) jwt.setExpirationTime("10m");
  return jwt.encrypt(c.key);
}
async function open(c: Settings, audience: string, encrypted: string) {
  const { payload } = await jwtDecrypt(encrypted, c.key, {
    audience,
    keyManagementAlgorithms: ["dir"],
    contentEncryptionAlgorithms: ["A256GCM"],
  });
  return payload;
}
const audience = ({ service, id }: AccountKey) => service + ":" + id;
function token(c: Settings, params: Record<string, string>) {
  return post(
    "https://oauth2.googleapis.com/token",
    new URLSearchParams({
      client_id: c.clientId,
      client_secret: c.clientSecret,
      ...params,
    }),
  );
}
const access = z.object({ access_token: z.string().min(1) });
const grant = z.object({ refresh: z.string().min(1) });
async function refresh(c: Settings, value: string) {
  return access.parse(
    await token(c, { grant_type: "refresh_token", refresh_token: value }),
  ).access_token;
}
async function sourceToken(
  config: Settings,
  source: AccountKey & { credential: string },
) {
  const { refresh: value } = grant.parse(
    await open(config, audience(source), source.credential),
  );
  return refresh(config, value);
}
async function syncOne(env: Bindings, config: Settings, source: GoogleSource) {
  const now = new Date();
  let report = null;
  try {
    report = await fetchReport(source, await sourceToken(config, source), now);
  } finally {
    await recordGoogleSync(env.DB, source, now, report);
  }
}
export async function syncGoogle(env: Bindings, key?: AccountKey) {
  if (!env.GOOGLE_OAUTH) return;
  const c = config(env);
  const sources = await googleSources(env.DB, key);
  const runs = await Promise.allSettled(
    sources.map((source) => syncOne(env, c, source)),
  );
  if (runs.some((r) => r.status === "rejected"))
    throw Error("Google sync failed");
}
export const google = new Hono<{ Bindings: Bindings }>();
google.get("/", async (c) =>
  c.json({
    configured: Boolean(c.env.GOOGLE_OAUTH),
    accounts: await googleReports(c.env.DB),
  }),
);
const videoRequest = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("compare"),
    id: z.string(),
    window: videoWindow.exclude(["recent"]),
  }),
  z.object({
    kind: z.literal("retention"),
    id: z.string(),
    video: videoId,
    window: videoWindow,
  }),
]);
google.post("/videos", async (c) => {
  const body: unknown = await c.req.json();
  const parsed = videoRequest.safeParse(body);
  if (!parsed.success) return c.body(null, 400);
  const request = parsed.data;
  const { id, window } = request;
  const source = await videoSource(c.env.DB, id);
  if (source?.report?.service !== "youtube" || !source.report.comparison)
    return c.body(null, 404);
  const { comparison, start } = source.report;
  const token = () =>
    sourceToken(config(c.env), {
      id,
      service: "youtube",
      credential: source.credential,
    });
  if (request.kind === "compare")
    return c.json(
      await comparePublished(
        id,
        await token(),
        start,
        comparison,
        request.window,
      ),
    );
  const video = comparison.uploads.find((v) => v.id === request.video);
  if (!video) return c.body(null, 404);
  const period = videoPeriod(video, window, start, comparison.through);
  if (!period) return c.body(null, 400);
  return c.json(
    await retentionByVideo(
      id,
      await token(),
      period.start,
      period.end,
      video.id,
    ),
  );
});
google.post("/start", async (c) => {
  const body: unknown = await c.req.json();
  const result = z.object({ service }).safeParse(body);
  if (!result.success) return c.body(null, 400);
  const cfg = config(c.env);
  const state = crypto.randomUUID();
  const verifier = base64url.encode(crypto.getRandomValues(new Uint8Array(32)));
  const challenge = base64url.encode(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)),
    ),
  );
  const provider = result.data.service;
  setCookie(
    c,
    cookie,
    await seal(cfg, "state", { state, verifier, service: provider }, true),
    options,
  );
  const params = new URLSearchParams({
    client_id: cfg.clientId,
    redirect_uri: new URL(callback, c.req.url).href,
    response_type: "code",
    scope: requested(provider).join(" "),
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
    access_type: "offline",
    prompt: "select_account consent",
  });
  return c.json({
    url: "https://accounts.google.com/o/oauth2/v2/auth?" + params.toString(),
  });
});
google.get("/callback", async (c) => {
  const raw = getCookie(c, cookie);
  const code = c.req.query("code");
  const failed = "/connections?google=failed";
  if (!raw || !code) return c.redirect(failed);
  const cfg = config(c.env);
  const data = z
    .object({ state: z.string(), service, verifier: z.string() })
    .parse(await open(cfg, "state", raw));
  if (data.state !== c.req.query("state")) return c.redirect(failed);
  const result = access
    .extend({ refresh_token: z.string().min(1), scope: z.string() })
    .parse(
      await token(cfg, {
        grant_type: "authorization_code",
        code,
        redirect_uri: new URL(callback, c.req.url).href,
        code_verifier: data.verifier,
      }),
    );
  const allowed = new Set(result.scope.split(" "));
  if (!requested(data.service).every((scope) => allowed.has(scope)))
    return c.redirect("/connections?google=scope");
  setCookie(
    c,
    cookie,
    await seal(
      cfg,
      "pending",
      { refresh: result.refresh_token, service: data.service },
      true,
    ),
    options,
  );
  return c.redirect("/connections?google=choose");
});
async function pending(env: Bindings, raw: string) {
  const cfg = config(env);
  const data = grant.extend({ service }).parse(await open(cfg, "pending", raw));
  const accounts = await availableAccounts(
    data.service,
    await refresh(cfg, data.refresh),
  );
  return { cfg, accounts, refresh: data.refresh };
}
google.get("/choices", async (c) => {
  const raw = getCookie(c, cookie);
  if (!raw) return c.body(null, 400);
  return c.json((await pending(c.env, raw)).accounts);
});
google.post("/cancel", (c) => {
  deleteCookie(c, cookie, { path: "/", secure: true });
  return c.body(null, 204);
});
for (const action of ["connect", "sync", "remove"]) {
  google.post("/" + action, async (c) => {
    const input: unknown = await c.req.json();
    const parsed = accountKey.safeParse(input);
    if (!parsed.success) return c.body(null, 400);
    const key = parsed.data;
    if (action === "remove") {
      await disconnectGoogle(c.env.DB, key);
      return c.body(null, 204);
    }
    if (action === "connect") {
      const raw = getCookie(c, cookie);
      if (!raw) return c.body(null, 400);
      const data = await pending(c.env, raw);
      const account = data.accounts.find(
        (a) => a.id === key.id && a.service === key.service,
      );
      if (!account) return c.body(null, 403);
      await connectGoogle(
        c.env.DB,
        account,
        await seal(data.cfg, audience(key), { refresh: data.refresh }),
      );
      deleteCookie(c, cookie, { path: "/", secure: true });
    }
    const task = syncGoogle(c.env, key);
    c.executionCtx.waitUntil(task);
    await task;
    return c.body(null, 204);
  });
}
// Google の応答には認可情報やアカウント名が含まれるため公開ログに渡さない。
google.onError((_, c) =>
  c.req.path === callback
    ? c.redirect("/connections?google=failed")
    : c.body(null, 502),
);
