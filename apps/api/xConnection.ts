import { Hono } from "hono";
import { getCookie, setCookie, deleteCookie } from "hono/cookie";
import { base64url, EncryptJWT, jwtDecrypt } from "jose";
import { z } from "zod";
import { alias, xId } from "@business-console/contracts/social";
import {
  configureSocial,
  socialAccount,
  replaceXCredential,
  type SocialAccount,
} from "@business-console/db";
import type { Bindings } from "./app.ts";
import { protect, unlock, secret } from "./socialAuth.ts";
import { ReadError } from "./xMetrics.ts";

const client = z.strictObject({
  clientId: z
    .string()
    .trim()
    .regex(/^[^\s:]{1,256}$/),
  clientSecret: z
    .string()
    .trim()
    .regex(/^\S{1,512}$/),
});
const pending = z.object({
  account: alias,
  client,
  state: z.string(),
  verifier: z.string(),
});
const session = z.object({
  client,
  token: z.string(),
  refresh: z.string(),
  expires: z.number(),
  refreshUntil: z.number(),
});
const scopes = ["tweet.read", "users.read", "offline.access"];
const cookie = "__Host-x-connect";
const options = {
  secure: true,
  httpOnly: true,
  path: "/",
  sameSite: "Lax" as const,
};
const callback = "/api/social/x/callback";
const failed = "/connections?x=failed";
export const xConnection = new Hono<{ Bindings: Bindings }>();

async function exchange(
  auth: z.infer<typeof client>,
  params: Record<string, string>,
) {
  const res = await fetch("https://api.x.com/2/oauth2/token", {
    method: "POST",
    headers: {
      Authorization: "Basic " + btoa(auth.clientId + ":" + auth.clientSecret),
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams(params),
    redirect: "manual",
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok)
    throw new ReadError(
      res.status === 400 || res.status === 401
        ? "X 再認証が必要です"
        : "X トークン更新失敗",
    );
  const raw: unknown = await res.json();
  const value = z
    .object({
      access_token: z.string().min(1),
      refresh_token: z.string().min(1),
      expires_in: z.int().positive(),
      scope: z.string(),
    })
    .parse(raw);
  const allowed = new Set(value.scope.split(" "));
  if (
    !scopes.every((scope) => allowed.has(scope)) ||
    allowed.size !== scopes.length
  )
    throw new ReadError("X 再認証が必要です");
  return {
    client: auth,
    token: value.access_token,
    refresh: value.refresh_token,
    expires: Date.now() + value.expires_in * 1000,
    refreshUntil: 0,
  };
}
xConnection.post("/", async (c) => {
  const raw: unknown = await c.req.json();
  const { account, auth } = z
    .strictObject({ account: alias, auth: client.nullable() })
    .parse(raw);
  if (!(await socialAccount(c.env.DB, account))) return c.body(null, 409);
  if (!auth) {
    deleteCookie(c, cookie, options);
    await configureSocial(c.env.DB, account, {
      xCredential: null,
      collect: false,
    });
    return c.json({ account });
  }
  const state = crypto.randomUUID();
  const verifier = base64url.encode(crypto.getRandomValues(new Uint8Array(32)));
  const challenge = base64url.encode(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)),
    ),
  );
  const encrypted = await new EncryptJWT({
    account,
    client: auth,
    state,
    verifier,
  })
    .setAudience("x-connect")
    .setExpirationTime("10m")
    .setProtectedHeader({ alg: "dir", enc: "A256GCM" })
    .encrypt(secret(c.env));
  setCookie(c, cookie, encrypted, { ...options, maxAge: 600 });
  const url = new URL("https://x.com/i/oauth2/authorize");
  url.search = new URLSearchParams({
    client_id: auth.clientId,
    scope: scopes.join(" "),
    response_type: "code",
    redirect_uri: new URL(callback, c.req.url).href,
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
  }).toString();
  return c.json({ url: url.href });
});
xConnection.get("/callback", async (c) => {
  const code = c.req.query("code"),
    raw = getCookie(c, cookie);
  if (!code || !raw) return c.redirect(failed);
  const verified = await jwtDecrypt(raw, secret(c.env), {
    audience: "x-connect",
    keyManagementAlgorithms: ["dir"],
    contentEncryptionAlgorithms: ["A256GCM"],
  });
  const data = pending.parse(verified.payload);
  if (data.state !== c.req.query("state")) return c.redirect(failed);
  deleteCookie(c, cookie, options);
  const a = await socialAccount(c.env.DB, data.account);
  if (!a) return c.redirect(failed);
  const auth = await exchange(data.client, {
    grant_type: "authorization_code",
    code,
    redirect_uri: new URL(callback, c.req.url).href,
    code_verifier: data.verifier,
  });
  const me = await fetch("https://api.x.com/2/users/me", {
    headers: { Authorization: "Bearer " + auth.token },
    redirect: "manual",
    signal: AbortSignal.timeout(15000),
  });
  if (!me.ok)
    return c.redirect(me.status === 402 ? "/connections?x=credits" : failed);
  const value: unknown = await me.json();
  const identity = z.object({ data: z.object({ id: xId }) }).parse(value);
  if (identity.data.id !== a.user) return c.redirect("/connections?x=mismatch");
  await configureSocial(c.env.DB, a.account, {
    xCredential: await protect(c.env, a.account, "x", auth),
    collect: false,
  });
  return c.redirect("/connections?x=connected");
});
xConnection.onError((err, c) => {
  if (c.req.method === "GET") return c.redirect(failed);
  return c.body(
    null,
    err instanceof z.ZodError || err instanceof SyntaxError ? 400 : 502,
  );
});

export async function xAccess(env: Bindings, a: SocialAccount) {
  if (!a.xCredential) throw new ReadError("X 再認証が必要です");
  const current = session.parse(
    await unlock(env, a.account, "x", a.xCredential),
  );
  const now = Date.now();
  if (current.expires > now + 60000) return current.token;
  const busy = new ReadError("X 認証を更新中です");
  if (current.refreshUntil > now) throw busy;
  const lease = await protect(env, a.account, "x", {
    ...current,
    refreshUntil: now + 60000,
  });
  if (!(await replaceXCredential(env.DB, a.account, a.xCredential, lease)))
    throw busy;
  const next = await exchange(current.client, {
    grant_type: "refresh_token",
    refresh_token: current.refresh,
  });
  if (
    !(await replaceXCredential(
      env.DB,
      a.account,
      lease,
      await protect(env, a.account, "x", next),
    ))
  )
    throw busy;
  return next.token;
}
