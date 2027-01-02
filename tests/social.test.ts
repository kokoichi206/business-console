import assert from "node:assert/strict";
import { test } from "node:test";
import { workerModules } from "./workerModules.ts";
import {
  FormData,
  Miniflare,
  Response,
  convertV4MiniflareOptions,
} from "miniflare";
import { applyTestMigrations } from "@business-console/db/testing";
import { findSocial, changeSocial, socialAccount } from "@business-console/db";
import { publication, report } from "@business-console/contracts/social";
import { nextRead } from "../apps/api/xMetrics.ts";
import { z } from "zod";

void test("公開日時を起点に次の観測を決め、非公開指標の期限前にも取得する", () => {
  const hour = 3600000,
    day = 24 * hour;
  for (const [at, next] of [
    [0, 300000],
    [day, day + 1800000],
    [3 * day, 3 * day + 3 * hour],
    [7 * day, 14 * day],
    [14 * day, 29 * day],
    [29 * day, 30 * day],
    [30 * day, 90 * day],
    [90 * day, null],
  ] as const)
    assert.equal(nextRead(0, at), next);
});
void test("動画付き予約から公開確認と観測までを分離した権限で実行する", async () => {
  const modules = await workerModules({
    stdin: {
      contents: `import local from "./tests/local.ts";import worker from "./apps/api/index.ts";export default {fetch:(r,e,c)=>new URL(r.url).pathname==="/tick"?worker.scheduled({cron:"3,8,13,18,23,28,33,38,43,48,53,58 * * * *"},e).then(()=>new Response("ok")):local.fetch(r,e,c)}`,
      resolveDir: process.cwd(),
    },
  });
  const account = "sample",
    user = "123456",
    id = "1234567890123456789",
    dueAt = new Date(Date.now() + 86400000).toISOString();
  const sentAt = new Date(Date.now() - 60000).toISOString();
  const base = {
    account,
    name: "example",
    organization: "org",
    channel: "one",
    user,
    token: "example-secret",
    expires: "2099-01-01",
  };
  let expectedId = id,
    sent = false,
    created = 0,
    reads = 0,
    uploads = 0,
    channelUser = user,
    blocked = false;
  let needsCredits = true,
    connectedUser = "999",
    challenge = "",
    exchanges = 0,
    refreshes = 0;
  const mf = new Miniflare(
    convertV4MiniflareOptions({
      modules,
      compatibilityDate: "2026-12-01",
      d1Databases: ["DB"],
      bindings: { SOCIAL_KEY: Buffer.alloc(32, 3).toString("base64url") },
      outboundService: async (req) => {
        const url = new URL(req.url);
        if (url.host === "api.x.com") {
          if (url.pathname === "/2/oauth2/token") {
            assert.equal(
              req.headers.get("authorization"),
              "Basic " + btoa("demo:client-secret"),
            );
            const values = new URLSearchParams(await req.text());
            const refresh = values.get("grant_type") === "refresh_token";
            if (refresh) {
              refreshes++;
              assert.equal(values.get("refresh_token"), "first-refresh");
            } else {
              exchanges++;
              assert.equal(values.get("code"), "example-code");
              assert.equal(
                values.get("redirect_uri"),
                "https://example.org/api/social/x/callback",
              );
              const verifier = values.get("code_verifier");
              assert(verifier);
              assert.equal(
                Buffer.from(
                  await crypto.subtle.digest(
                    "SHA-256",
                    new TextEncoder().encode(verifier),
                  ),
                ).toString("base64url"),
                challenge,
              );
            }
            return Response.json({
              access_token: refresh ? "renewed" : "initial",
              refresh_token: refresh ? "next-refresh" : "first-refresh",
              expires_in: refresh ? 7200 : 30,
              scope: "tweet.read users.read offline.access",
            });
          }
          if (url.pathname === "/2/users/me") {
            assert.equal(req.headers.get("authorization"), "Bearer initial");
            if (needsCredits) return new Response(null, { status: 402 });
            return Response.json({ data: { id: connectedUser } });
          }
          reads++;
          assert.equal(url.pathname, "/2/users/" + user + "/tweets");
          assert.equal(req.headers.get("authorization"), "Bearer renewed");
          assert.equal(
            url.searchParams.get("since_id"),
            String(BigInt(expectedId) - 1n),
          );
          assert.equal(
            url.searchParams.get("until_id"),
            String(BigInt(expectedId) + 1n),
          );
          assert.match(
            url.searchParams.get("tweet.fields") ?? "",
            /non_public_metrics/,
          );
          if (blocked) return new Response(null, { status: 402 });
          return Response.json({
            data: [
              {
                id: expectedId,
                author_id: user,
                text: "sample",
                created_at: sentAt,
                public_metrics: { impression_count: 25 },
                non_public_metrics: { url_link_clicks: 0 },
              },
            ],
          });
        }
        assert.equal(req.headers.get("authorization"), "Bearer " + base.token);
        if (url.host === "uploads.buffer.com") {
          uploads++;
          assert.equal(await req.text(), "video");
          return Response.json(
            { id: "asset", type: "video", status: "ready" },
            { status: 201 },
          );
        }
        assert.equal(url.host, "api.buffer.com");
        const raw: unknown = await req.json();
        const { query, variables } = z
          .object({
            query: z.string(),
            variables: z.record(z.string(), z.unknown()),
          })
          .parse(raw);
        if (query.includes("channels("))
          return Response.json({
            data: {
              channels: [
                {
                  id: "one",
                  name: "example",
                  service: "twitter",
                  serviceId: channelUser,
                  isDisconnected: false,
                  isLocked: false,
                },
              ],
            },
          });
        if (query.includes("createPost(")) {
          const input = z
            .object({
              channelId: z.literal("one"),
              text: z.string(),
              assets: z.array(
                z.object({ video: z.object({ id: z.string() }) }),
              ),
            })
            .parse(variables.in);
          if (created === 0) assert.equal(input.assets[0]?.video.id, "asset");
          assert.match(input.text, /utm_content=/);
          created++;
          return Response.json({
            data: { createPost: { post: { id: "reservation" + created } } },
          });
        }
        if (query.includes("deletePost("))
          return Response.json({ data: { deletePost: { id: variables.id } } });
        return Response.json({
          data: {
            post: {
              id: variables.id,
              status: sent ? "sent" : "scheduled",
              dueAt,
              sentAt: sent ? sentAt : null,
              channelId: "one",
              externalLink: sent ? "https://x.com/example/status/" + id : null,
            },
          },
        });
      },
    }),
  );
  try {
    const db = await mf.getD1Database("DB");
    await applyTestMigrations(db);
    const origin = "https://example.org";
    function send(path: string, body?: object, role = "owner") {
      const form = body instanceof FormData;
      return mf.dispatchFetch(
        origin + (role === "owner" ? "/api/social/" : "/publisher/") + path,
        {
          headers: {
            Origin: origin,
            "Cf-Access-Jwt-Assertion": role,
            ...(form ? {} : { "Content-Type": "application/json" }),
          },
          ...(body
            ? { method: "POST", body: form ? body : JSON.stringify(body) }
            : {}),
        },
      );
    }
    assert.equal((await send("bind", base)).status, 200);
    assert.notEqual((await socialAccount(db, account))?.credential, base.token);
    const input = {
      account,
      external_key: "first",
      scheduled_at: dueAt,
      text: "demo {{link}}",
      landing_url: "https://example.org/play/?invite=a&utm_campaign=test#part",
    };
    assert.equal((await send("schedule", input, "publisher")).status, 403);
    assert.equal(
      (await send("permissions", { account, publish: true, collect: false }))
        .status,
      200,
    );
    const form = new FormData();
    form.set("input", JSON.stringify(input));
    form.set("video", new Blob(["video"], { type: "video/mp4" }), "sample.mp4");
    const first = await send("schedule", form, "publisher");
    assert.equal(first.status, 200);
    const raw: unknown = await first.json();
    const post = publication.parse(raw);
    assert.equal(post.status, "scheduled");
    assert(post.url);
    assert.equal(new URL(post.url).searchParams.get("invite"), "a");
    assert.equal(new URL(post.url).hash, "#part");
    assert.equal(new URL(post.url).searchParams.get("utm_campaign"), "test");
    assert.doesNotMatch(
      JSON.stringify(raw),
      /reservation1|example-secret|fingerprint/,
    );
    assert.equal((await send("schedule", form, "publisher")).status, 200);
    assert.equal((await send("schedule", input, "publisher")).status, 409);
    assert.equal(uploads, 1);
    assert.equal(created, 1);
    assert.equal(
      (await send("cancel", { account, external_key: "first" }, "publisher"))
        .status,
      200,
    );
    assert.equal((await findSocial(db, input))?.status, "canceled");
    const second = { ...input, external_key: "second" };
    assert.equal((await send("schedule", second, "publisher")).status, 200);
    const row = await findSocial(db, second);
    assert(row);
    await changeSocial(db, row, { next: 0 });
    sent = true;
    const tick = () => mf.dispatchFetch(origin + "/tick");
    await tick();
    assert.equal(reads, 0);
    assert.equal((await findSocial(db, second))?.post_id, id);
    const auth = { clientId: "demo", clientSecret: "client-secret" };
    async function start() {
      const res = await send("x", { account, auth });
      assert.equal(res.status, 200);
      const cookie = res.headers.get("set-cookie");
      assert(
        cookie &&
          cookie.includes("HttpOnly") &&
          cookie.includes("Secure") &&
          cookie.includes("SameSite=Lax"),
      );
      assert(!cookie.includes("client-secret"));
      const raw: unknown = await res.json();
      const url = new URL(z.object({ url: z.url() }).parse(raw).url);
      assert.equal(
        url.origin + url.pathname,
        "https://x.com/i/oauth2/authorize",
      );
      assert.equal(
        url.searchParams.get("scope"),
        "tweet.read users.read offline.access",
      );
      assert.equal(url.searchParams.get("code_challenge_method"), "S256");
      assert(!url.href.includes("client-secret"));
      challenge = url.searchParams.get("code_challenge") ?? "";
      return {
        cookie: cookie.split(";")[0] ?? "",
        state: url.searchParams.get("state") ?? "",
      };
    }
    async function callback({
      cookie,
      state,
    }: {
      cookie: string;
      state: string;
    }) {
      const res = await mf.dispatchFetch(
        origin + "/api/social/x/callback?code=example-code&state=" + state,
        {
          redirect: "manual",
          headers: { cookie, "Cf-Access-Jwt-Assertion": "owner" },
        },
      );
      return res.headers.get("location");
    }
    const firstLogin = await start();
    assert.equal(
      await callback({ ...firstLogin, state: "bad" }),
      "/connections?x=failed",
    );
    assert.equal(exchanges, 0);
    assert.equal(await callback(firstLogin), "/connections?x=credits");
    assert.equal((await socialAccount(db, account))?.xCredential, null);
    needsCredits = false;
    assert.equal(await callback(await start()), "/connections?x=mismatch");
    assert.equal((await socialAccount(db, account))?.xCredential, null);
    connectedUser = user;
    assert.equal(await callback(await start()), "/connections?x=connected");
    assert.equal((await socialAccount(db, account))?.collect, false);
    assert.equal(reads, 0);
    assert.equal(
      (await send("permissions", { account, publish: true, collect: true }))
        .status,
      200,
    );
    await Promise.all([tick(), tick()]);
    assert.equal(reads, 1);
    const detail = await send(
      "detail?account=sample&external_key=second",
      undefined,
      "publisher",
    );
    const value: unknown = await detail.json();
    const result = report.parse(value);
    assert.equal(result.samples[0]?.metrics?.url_link_clicks, 0);
    assert.equal(result.samples[0]?.metrics?.user_profile_clicks, undefined);
    const preview = await mf.dispatchFetch(origin + "/api/bi/preview", {
      method: "POST",
      headers: {
        Origin: origin,
        "Cf-Access-Jwt-Assertion": "owner",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        source: "d1",
        title: "検証",
        board: "SNS",
        chart: "bar",
        frequency: 0,
        sql: "SELECT p.external_key,p.impression_count + s.url_link_clicks FROM posts p JOIN samples s USING(id)",
      }),
    });
    const chart: unknown = await preview.json();
    assert.deepEqual(chart, {
      data: [{ label: "second", value: 25 }],
      through: null,
      bytes: 0,
    });
    const list = await send("posts?account=sample", undefined, "publisher");
    const items: unknown = await list.json();
    assert.equal(
      publication
        .array()
        .parse(items)
        .find((p) => p.external_key === "second")?.latest?.metrics
        ?.impression_count,
      25,
    );
    assert.equal(reads, 1);
    channelUser = "999";
    await send("schedule", { ...input, external_key: "third" }, "publisher");
    assert.equal(created, 2);
    blocked = true;
    const latest = await findSocial(db, second);
    assert(latest);
    await changeSocial(db, latest, { next: 0 });
    await tick();
    assert.equal((await socialAccount(db, account))?.collect, false);
    blocked = false;
    assert.equal(
      (await send("observe", { account, external_key: "second" })).status,
      200,
    );
    assert.equal(reads, 3);
    expectedId = String(BigInt(Date.now() - 1288834974657 - 3600000) << 22n);
    const manual = { account, external_key: "existing", post_id: expectedId };
    const existing = await send("track", manual);
    assert.equal(existing.status, 200);
    const historical: unknown = await existing.json();
    assert.equal(report.parse(historical).post.text, "sample");
    assert.equal((await send("track", manual)).status, 409);
    assert.equal((await send("track", manual, "publisher")).status, 404);
    await tick();
    assert.equal(reads, 4);
    assert.equal(refreshes, 1);
    assert.equal(
      (await send("permissions", { account, publish: false, collect: false }))
        .status,
      200,
    );
    assert.equal(
      (await send("posts?account=sample", undefined, "publisher")).status,
      403,
    );
    assert.deepEqual(
      JSON.parse(await (await send("accounts", undefined, "publisher")).text()),
      [],
    );
  } finally {
    await mf.dispose();
  }
});
