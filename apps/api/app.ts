import { social, settings } from "./social.ts";
import { bi } from "./bi.ts";
import {
  gameIntervalRequest,
  gameTrendRequest,
  intervalLength,
} from "@business-console/contracts/site-events";
import { gameTrend } from "./gameTrend.ts";
import { gameIntervals } from "./gameIntervals.ts";
import { loadPages, syncPages } from "./pages.ts";
import {
  readAudience,
  saveLaunch,
  importPublications,
  listPublications,
  targets,
  metricsFor,
  latestObservation,
} from "@business-console/db";
import { google } from "./google.ts";
import { fetchRealtimeStarts } from "./realtimeStarts.ts";
import { recent } from "./monitor.ts";
import type { D1Database, R2Bucket } from "@cloudflare/workers-types";
import { loadSites, syncSites } from "./siteEvents.ts";
import { connection, load, sync } from "./analytics.ts";
import { syncAudience } from "./audience.ts";
import { shifted } from "@business-console/contracts/time";
import { launch, minute } from "@business-console/contracts/analytics";
import { createMiddleware } from "hono/factory";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { batch } from "@business-console/contracts/publications";
export type Bindings = {
  DB: D1Database;
  POPULARITY: R2Bucket;
  ANALYTICS: string;
  BI_READER?: string;
  SOCIAL_WRITER?: string;
  GOOGLE_OAUTH: string;
  ASSETS: { fetch(request: Request): Promise<Response> };
  TEAM: string;
  OWNER_AUD: string;
  AGENT_AUD: string;
  CLIENT_ID: string;
  SOCIAL_KEY?: string;
  PUBLISHER_AUD?: string;
  PUBLISHER_ID?: string;
  REVISION: string;
};
export type Role = "publisher" | "agent" | "owner";
export function createApp(
  verify: (env: Bindings, role: Role, token: string) => Promise<boolean>,
) {
  const app = new Hono<{ Bindings: Bindings }>();
  app.use("*", async (c, next) => {
    const role = c.req.path.startsWith("/publisher/")
      ? "publisher"
      : c.req.path.startsWith("/agent/")
        ? "agent"
        : "owner";
    if (
      !(await verify(
        c.env,
        role,
        c.req.header("Cf-Access-Jwt-Assertion") ?? "",
      ))
    )
      return c.text("認証が必要です", 403);
    if (role === "agent" && c.req.method !== "GET") return c.body(null, 405);
    c.header("Cache-Control", "private, no-store");
    c.header("X-Content-Type-Options", "nosniff");
    c.header("Referrer-Policy", "no-referrer");
    c.header(
      "Content-Security-Policy",
      "default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
    );
    await next();
  });
  app.get("/api/analytics", async (c) =>
    c.json(c.env.ANALYTICS ? await load(c.env) : null),
  );
  const audience = (env: Bindings) =>
    readAudience(env.DB, connection(env).scope);
  app.get("/api/analytics/audience", async (c) =>
    c.json(c.env.ANALYTICS ? await audience(c.env) : null),
  );
  app.get("/api/sites", async (c) =>
    c.json(c.env.ANALYTICS ? await loadSites(c.env) : []),
  );
  app.get("/api/pages", async (c) =>
    c.json(c.env.ANALYTICS ? await loadPages(c.env) : []),
  );
  const writes = createMiddleware<{ Bindings: Bindings }>(async (c, next) => {
    if (
      c.req.header("Origin") !== new URL(c.req.url).origin ||
      c.req.header("Content-Type") !== "application/json"
    )
      return c.body(null, 403);
    await next();
  });
  for (const path of ["/api/analytics/*", "/api/sites/*", "/api/pages/*"])
    app.use(path, bodyLimit({ maxSize: 1024 }), writes);
  app.use("/api/google/*", bodyLimit({ maxSize: 1024 }), async (c, next) =>
    c.req.method === "POST" ? writes(c, next) : next(),
  );
  app.use("/api/bi/*", bodyLimit({ maxSize: 262144 }), async (c, next) =>
    c.req.method === "POST" ? writes(c, next) : next(),
  );
  app.use("/api/social/*", async (c, next) => {
    if (
      c.req.method === "POST" &&
      (c.req.header("Origin") !== new URL(c.req.url).origin ||
        (c.req.header("Content-Type") !== "application/json" &&
          !(
            c.req.path === "/api/social/schedule" &&
            c.req.header("Content-Type")?.startsWith("multipart/form-data;")
          )))
    )
      return c.body(null, 403);
    await next();
  });
  app.route("/api/social", settings);
  app.route("/api/social", social(false));
  app.route("/publisher", social(true));
  app.all("/publisher/*", (c) => c.body(null, 404));
  app.route("/api/bi", bi);
  app.route("/api/google", google);
  app.post("/api/pages/games", async (c) => {
    const body: unknown = await c.req.json();
    const parsed = gameIntervalRequest.safeParse(body);
    const now = new Date();
    if (
      !parsed.success ||
      (parsed.data.end !== undefined && parsed.data.end > now)
    )
      return c.body(null, 400);
    if (!c.env.ANALYTICS) return c.body(null, 503);
    return c.json(await gameIntervals(c.env, parsed.data, now));
  });
  app.post("/api/pages/games/trend", async (c) => {
    const body: unknown = await c.req.json();
    const parsed = gameTrendRequest.safeParse(body);
    if (!parsed.success) return c.body(null, 400);
    const { end, interval, observedMinutes } = parsed.data;
    const lastMinute =
      observedMinutes === undefined
        ? end
        : shifted(
            end,
            (observedMinutes - 1) * minute - intervalLength(interval),
            "millisecond",
          );
    if (lastMinute > new Date()) return c.body(null, 400);
    if (!c.env.ANALYTICS) return c.body(null, 503);
    return c.json(await gameTrend(c.env, parsed.data));
  });
  app.post("/api/pages/sync", async (c) => {
    if (!c.env.ANALYTICS) return c.body(null, 503);
    const task = syncPages(c.env);
    c.executionCtx.waitUntil(task);
    await task;
    return c.body(null, 204);
  });
  app.post("/api/sites/sync", async (c) => {
    if (!c.env.ANALYTICS || !connection(c.env).sites) return c.body(null, 503);
    const task = syncSites(c.env);
    c.executionCtx.waitUntil(task);
    await task;
    return c.body(null, 204);
  });
  app.post("/api/analytics/audience", async (c) => {
    if (!c.env.ANALYTICS) return c.body(null, 503);
    await syncAudience(c.env);
    return c.json(await audience(c.env));
  });
  app.post("/api/analytics/realtime", async (c) =>
    c.json(c.env.ANALYTICS ? await fetchRealtimeStarts(c.env) : null),
  );
  app.post("/api/analytics/sync", async (c) => {
    if (!c.env.ANALYTICS) return c.body(null, 503);
    const task = sync(c.env);
    c.executionCtx.waitUntil(task);
    await task;
    return c.body(null, 204);
  });
  app.post("/api/analytics/launch", async (c) => {
    const body: unknown = await c.req.json();
    const result = launch.safeParse(body);
    if (
      !result.success ||
      (result.data.launched !== null && result.data.launched > new Date())
    )
      return c.body(null, 400);
    if (!c.env.ANALYTICS) return c.body(null, 503);
    const { scope } = connection(c.env);
    const { path, launched } = result.data;
    await saveLaunch(c.env.DB, scope, path, launched);
    return c.body(null, 204);
  });
  app.post(
    "/api/publications",
    bodyLimit({ maxSize: 512 * 1024 }),
    async (c) => {
      if (
        c.req.header("Origin") !== new URL(c.req.url).origin ||
        c.req.header("Content-Type") !== "application/json"
      )
        return c.body(null, 403);
      const payload: unknown = await c.req.json();
      const input = batch.safeParse(payload);
      if (!input.success) return c.body(null, 400);
      await importPublications(c.env.DB, input.data);
      return c.body(null, 204);
    },
  );
  app.get("/api/publications", async (c) =>
    c.json(await listPublications(c.env.DB)),
  );
  app.on("GET", ["/agent/game-monitor", "/api/game-monitor"], async (c) => {
    const [realtime, bite] = await Promise.all([
      recent(c.env, "live"),
      recent(c.env, "bite"),
    ]);
    return c.json({ realtime, bite });
  });
  app.on("GET", ["/agent/booth-monitor", "/api/booth-monitor"], async (c) =>
    c.json({ booth: await recent(c.env, "booth") }),
  );
  app.get("/agent/targets", async (c) => c.json(await targets(c.env.DB)));
  app.get("/agent/metrics", async (c) => {
    const target = c.req.query("target");
    const channel = c.req.query("channel");
    if (!target || !channel) return c.body(null, 400);
    return c.json(await metricsFor(c.env.DB, channel, target));
  });
  app.get("/agent/status", async (c) =>
    c.json({
      revision: c.env.REVISION,
      latest: await latestObservation(c.env.DB),
    }),
  );
  app.on("GET", ["/api/*", "/agent/*"], (c) => c.body(null, 404));
  app.get("*", (c) => c.env.ASSETS.fetch(c.req.raw));
  return app;
}
