import { recent } from "./monitor.ts";
import type { D1Database } from "@cloudflare/workers-types";
import { loadSites, syncSites } from "./siteEvents.ts";
import { connection, load, sync } from "./analytics.ts";
import { launch } from "@business-console/contracts/analytics";
import { createMiddleware } from "hono/factory";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { batch, records } from "@business-console/contracts/publications";
export type Bindings = {
  DB: D1Database;
  ANALYTICS: string;
  ASSETS: { fetch(request: Request): Promise<Response> };
  TEAM: string;
  OWNER_AUD: string;
  AGENT_AUD: string;
  CLIENT_ID: string;
  REVISION: string;
};
export type Role = "agent" | "owner";
export function createApp(
  verify: (env: Bindings, role: Role, token: string) => Promise<boolean>,
) {
  const app = new Hono<{ Bindings: Bindings }>();
  app.use("*", async (c, next) => {
    const role = c.req.path.startsWith("/agent/") ? "agent" : "owner";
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
  app.get("/api/sites", async (c) =>
    c.json(c.env.ANALYTICS ? await loadSites(c.env) : []),
  );
  const writes = createMiddleware<{ Bindings: Bindings }>(async (c, next) => {
    if (
      c.req.header("Origin") !== new URL(c.req.url).origin ||
      c.req.header("Content-Type") !== "application/json"
    )
      return c.body(null, 403);
    await next();
  });
  for (const path of ["/api/analytics/*", "/api/sites/*"])
    app.use(path, bodyLimit({ maxSize: 1024 }), writes);
  app.post("/api/sites/sync", async (c) => {
    if (!c.env.ANALYTICS || !connection(c.env).sites) return c.body(null, 503);
    const task = syncSites(c.env);
    c.executionCtx.waitUntil(task);
    await task;
    return c.body(null, 204);
  });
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
      (result.data.launched !== null && result.data.launched > Date.now())
    )
      return c.body(null, 400);
    if (!c.env.ANALYTICS) return c.body(null, 503);
    const { scope } = connection(c.env);
    const { path, launched } = result.data;
    if (launched === null)
      await c.env.DB.prepare(
        "DELETE FROM game_launches WHERE scope=? AND path=?",
      )
        .bind(scope, path)
        .run();
    else
      await c.env.DB.prepare(
        "INSERT INTO game_launches VALUES(?,?,?) ON CONFLICT(scope,path) DO UPDATE SET launched=excluded.launched",
      )
        .bind(scope, path, launched)
        .run();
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
      const db = c.env.DB;
      const json = JSON.stringify(input.data);
      await db.batch([
        db
          .prepare(
            `INSERT INTO publications
          SELECT value->>'channel',value->>'id',value->>'target',value->>'published',value->>'url' FROM json_each(?) WHERE true
          ON CONFLICT(channel,id) DO UPDATE SET target=excluded.target,published=excluded.published,url=excluded.url`,
          )
          .bind(json),
        db
          .prepare(
            `INSERT INTO observations
          SELECT p.value->>'channel',p.value->>'id',m.value->>'name',m.value->>'at',m.value->>'value',m.value->>'unit'
          FROM json_each(?) p, json_each(p.value,'$.metrics') m WHERE true
          ON CONFLICT(channel,id,name,at,unit) DO UPDATE SET value=excluded.value`,
          )
          .bind(json),
      ]);
      return c.body(null, 204);
    },
  );
  app.get("/api/publications", async (c) => {
    const { results } = await c.env.DB.prepare(
      `SELECT p.*, (SELECT json_group_array(json_object('name',name,'at',at,'value',value,'unit',unit) ORDER BY at DESC)
 FROM observations o WHERE o.channel=p.channel AND o.id=p.id) AS metrics FROM publications p ORDER BY published DESC`,
    ).all<{ metrics: string }>();
    return c.json(
      records.parse(
        results.map((p) => ({ ...p, metrics: parseMetrics(p.metrics) })),
      ),
    );
  });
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
  app.get("/agent/targets", async (c) =>
    c.json(
      (
        await c.env.DB.prepare(
          "SELECT DISTINCT channel,target FROM publications ORDER BY channel,target",
        ).all()
      ).results,
    ),
  );
  app.get("/agent/metrics", async (c) => {
    const target = c.req.query("target");
    const channel = c.req.query("channel");
    if (!target || !channel) return c.body(null, 400);
    return c.json(
      (
        await c.env.DB.prepare(
          "SELECT p.id,p.published,o.name,o.at,o.value,o.unit FROM publications p JOIN observations o USING(channel,id) WHERE p.target=? AND p.channel=? ORDER BY at DESC LIMIT 100",
        )
          .bind(target, channel)
          .all()
      ).results,
    );
  });
  app.get("/agent/status", async (c) =>
    c.json({
      revision: c.env.REVISION,
      latest: await c.env.DB.prepare("SELECT max(at) FROM observations").first(
        "max(at)",
      ),
    }),
  );
  app.on("GET", ["/api/*", "/agent/*"], (c) => c.body(null, 404));
  app.get("*", (c) => c.env.ASSETS.fetch(c.req.raw));
  return app;
}
function parseMetrics(value: string): unknown {
  return JSON.parse(value);
}
