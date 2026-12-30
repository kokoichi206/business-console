import assert from "node:assert/strict";
import { test } from "node:test";
import { build } from "esbuild";
import { Miniflare, Response, convertV4MiniflareOptions } from "miniflare";
import { applyTestMigrations } from "@business-console/db/testing";
import { googleSources } from "@business-console/db";
import { connections, account } from "@business-console/contracts/google";
import { z } from "zod";

void test("本人の同意後に選んだ接続先だけを登録し両サービスの実績を独立して更新する", async () => {
  const bundle = await build({
    entryPoints: ["tests/local.ts"],
    bundle: true,
    format: "esm",
    write: false,
  });
  const script = bundle.outputFiles[0]?.text;
  assert(script);
  const channel = "UC" + "a".repeat(22);
  const clientId = "example";
  let scope = "",
    challenge = "",
    partial = false;
  const mf = new Miniflare(
    convertV4MiniflareOptions({
      modules: true,
      script,
      compatibilityDate: "2026-11-01",
      d1Databases: ["DB"],
      bindings: {
        GOOGLE_OAUTH: JSON.stringify({
          clientId,
          clientSecret: "test-secret",
          key: Buffer.alloc(32).toString("base64url"),
        }),
      },
      outboundService: async (req) => {
        const url = new URL(req.url);
        if (url.hostname === "oauth2.googleapis.com") {
          const form = new URLSearchParams(await req.text());
          assert.equal(form.get("client_secret"), "test-secret");
          if (form.has("code")) {
            const verifier = form.get("code_verifier");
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
            return Response.json({
              access_token: "initial",
              scope,
              refresh_token: "test-refresh",
            });
          }
          assert.equal(form.get("refresh_token"), "test-refresh");
          return Response.json({ access_token: "access" });
        }
        assert.equal(req.headers.get("authorization"), "Bearer access");
        if (url.pathname === "/youtube/v3/channels") {
          assert.equal(url.searchParams.get("mine"), "true");
          return Response.json({
            items: [{ id: channel, snippet: { title: "動画 A" } }],
          });
        }
        if (url.pathname === "/v2/accounts")
          return Response.json({
            accounts: [
              {
                name: "accounts/pub-123",
                displayName: "広告 A",
                timeZone: { id: "Asia/Tokyo" },
              },
            ],
          });
        if (url.pathname === "/v2/reports") {
          assert.equal(url.searchParams.get("ids"), "channel==" + channel);
          return Response.json({
            columnHeaders: [
              "day",
              "views",
              "estimatedMinutesWatched",
              "subscribersGained",
              "subscribersLost",
            ].map((name) => ({ name })),
            rows: [[url.searchParams.get("endDate"), 20, 8, 2, 0]],
          });
        }
        assert.equal(url.pathname, "/v2/accounts/pub-123/reports:generate");
        assert.deepEqual(url.searchParams.getAll("dimensions"), [
          "DATE",
          "DOMAIN_NAME",
        ]);
        return Response.json({
          headers: [
            "DATE",
            "DOMAIN_NAME",
            "ESTIMATED_EARNINGS",
            "PAGE_VIEWS",
            "CLICKS",
          ].map((name) => ({ name, currencyCode: "JPY" })),
          totalMatchedRows: partial ? "2" : "1",
          rows: [
            {
              cells: ["2026-11-20", "example.com", "12.34", "123", "0"].map(
                (value) => ({ value }),
              ),
            },
          ],
        });
      },
    }),
  );
  try {
    const db = await mf.getD1Database("DB");
    await applyTestMigrations(db);
    const origin = "https://example.com";
    let cookie = "";
    const send = (path: string, data?: object) =>
      mf.dispatchFetch(origin + "/api/google" + path, {
        redirect: "manual",
        headers: {
          "Cf-Access-Jwt-Assertion": "owner",
          Origin: origin,
          "Content-Type": "application/json",
          cookie,
        },
        ...(data ? { method: "POST", body: JSON.stringify(data) } : {}),
      });
    const extract = (value: string | null) => {
      assert(value && value.includes("HttpOnly"));
      return value.split(";")[0] ?? "";
    };
    for (const service of ["youtube", "adsense"]) {
      const start = await send("/start", { service });
      assert.equal(start.status, 200);
      cookie = extract(start.headers.get("Set-Cookie"));
      const json: unknown = await start.json();
      const params = new URL(z.object({ url: z.url() }).parse(json).url)
        .searchParams;
      scope = params.get("scope") ?? "";
      challenge = params.get("code_challenge") ?? "";
      assert(scope.includes(service + ".readonly"));
      assert.equal(params.get("redirect_uri"), origin + "/api/google/callback");
      assert.equal(
        (await send("/callback?code=c&state=wrong")).headers.get("location"),
        "/connections?google=failed",
      );
      const callback = await send(
        "/callback?code=c&state=" + params.get("state"),
      );
      assert.equal(
        callback.headers.get("location"),
        "/connections?google=choose",
      );
      cookie = extract(callback.headers.get("Set-Cookie"));
      const choices = await send("/choices");
      assert.equal(choices.status, 200);
      const list: unknown = await choices.json();
      const [a] = account.array().parse(list);
      assert(a);
      assert.equal(
        (await send("/connect", { service, id: "unknown" })).status,
        403,
      );
      assert.equal((await send("/connect", a)).status, 204);
    }
    for (const source of await googleSources(db))
      assert(!source.credential.includes("test-refresh"));
    const get = async () => {
      const response = await send("");
      const raw = await response.text();
      assert(!/credential|test-refresh|test-secret/.test(raw));
      return connections.parse(JSON.parse(raw)).accounts;
    };
    const [ad, yt] = await get();
    assert.deepEqual(yt?.report?.rows[0], {
      day: yt?.report?.end,
      views: 20,
      minutes: 8,
      gained: 2,
      lost: 0,
    });
    assert.deepEqual(ad?.report?.rows[0], {
      day: "2026-11-20",
      domain: "example.com",
      earnings: 12.34,
      views: 123,
      clicks: 0,
    });
    assert(ad);
    partial = true;
    assert.equal(
      (await send("/sync", { service: ad.service, id: ad.id })).status,
      502,
    );
    const [stale] = await get();
    assert(
      stale?.attempted && stale.fetched && stale.attempted > stale.fetched,
    );
    assert.deepEqual(stale.report, ad.report);
    assert.equal(
      (await send("/remove", { service: ad.service, id: ad.id })).status,
      204,
    );
    assert.deepEqual(await get(), [yt]);
  } finally {
    await mf.dispose();
  }
});
