import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { batch, records } from "../../shared/model.ts";
export type Bindings = {
  DB: D1Database;
  ASSETS: Fetcher;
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
      const posts = db.prepare(
        "INSERT INTO publications VALUES (?,?,?,?,?) ON CONFLICT(channel,id) DO UPDATE SET target=excluded.target,published=excluded.published,url=excluded.url",
      );
      const observations = db.prepare(
        "INSERT INTO observations VALUES (?,?,?,?,?,?) ON CONFLICT(channel,id,name,at,unit) DO UPDATE SET value=excluded.value",
      );
      await db.batch(
        input.data.flatMap((p) => [
          posts.bind(p.channel, p.id, p.target, p.published, p.url),
          ...p.metrics.map((m) =>
            observations.bind(p.channel, p.id, m.name, m.at, m.value, m.unit),
          ),
        ]),
      );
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
