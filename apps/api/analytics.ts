import { importPKCS8, SignJWT } from "jose";
import { z } from "zod";
import type { Bindings } from "./app.ts";
import {
  dateKey,
  day,
  gamePath,
  point,
  type Point,
} from "../../shared/analytics.ts";
const config = z.object({
  property: z.string().regex(/^\d+$/),
  host: z.hostname(),
  email: z.email(),
  key: z.string(),
});
export function connection(env: Bindings) {
  const c = config.parse(JSON.parse(env.ANALYTICS));
  return { ...c, scope: c.property + "@" + c.host };
}
type Config = ReturnType<typeof connection>;
async function post(
  url: string,
  body: string | URLSearchParams,
  token?: string,
) {
  const res = await fetch(url, {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(20000),
    body,
    headers: token
      ? { "Content-Type": "application/json", Authorization: "Bearer " + token }
      : {},
  });
  if (!res.ok) throw new Error("Google HTTP " + res.status);
  const data: unknown = await res.json();
  return data;
}
async function access(c: Config) {
  const url = "https://oauth2.googleapis.com/token";
  const key = await importPKCS8(c.key, "RS256");
  const assertion = await new SignJWT({
    scope: "https://www.googleapis.com/auth/analytics.readonly",
  })
    .setProtectedHeader({ alg: "RS256" })
    .setIssuer(c.email)
    .setAudience(url)
    .setIssuedAt()
    .setExpirationTime("5m")
    .sign(key);
  return z
    .object({ access_token: z.string().min(1) })
    .parse(
      await post(
        url,
        new URLSearchParams({
          grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
          assertion,
        }),
      ),
    ).access_token;
}
const cell = z.object({ value: z.string() });
const report = z.object({
  metadata: z.object({
    timeZone: z.literal("Asia/Tokyo"),
    subjectToThresholding: z.boolean().optional(),
    dataLossFromOtherRow: z.boolean().optional(),
    samplingMetadatas: z.array(z.unknown()).optional(),
  }),
  rowCount: z.int().nonnegative().default(0),
  rows: z
    .array(
      z.object({
        dimensionValues: z.tuple([cell, cell, cell]),
        metricValues: z.tuple([cell]),
      }),
    )
    .default([]),
});
export function decode(value: unknown, date: string) {
  const { metadata: m, rowCount, rows } = report.parse(value);
  if (
    m.dataLossFromOtherRow ||
    m.subjectToThresholding ||
    m.samplingMetadatas?.length ||
    rowCount !== rows.length
  )
    throw new Error("incomplete");
  const points: Point[] = [];
  for (const {
    dimensionValues: [stamp, path, source],
    metricValues: [count],
  } of rows) {
    const t = stamp.value;
    if (
      t.slice(0, 8) !== date.replaceAll("-", "") ||
      !/^\d{8}([01]\d|2[0-3])[0-5]\d$/.test(t) ||
      !/^\d+$/.test(count.value) ||
      source.value === "(other)"
    )
      throw new Error("incomplete");
    const normalized = gamePath.parse(path.value.replace(/\/$/, ""));
    points.push(
      point.parse([
        Date.parse(
          date + "T" + t.slice(8, 10) + ":" + t.slice(10) + ":00+09:00",
        ),
        normalized,
        source.value,
        Number(count.value),
      ]),
    );
  }
  return points;
}
export async function getDay(c: Config, date: string, token: string) {
  const exact = (fieldName: string, value: string) => ({
    filter: {
      fieldName,
      stringFilter: { matchType: "EXACT", value, caseSensitive: true },
    },
  });
  const payload = {
    dateRanges: [{ startDate: date, endDate: date }],
    dimensions: [
      "dateHourMinute",
      "pagePath",
      "sessionDefaultChannelGroup",
    ].map((name) => ({ name })),
    metrics: [{ name: "eventCount" }],
    dimensionFilter: {
      andGroup: {
        expressions: [
          exact("hostName", c.host),
          exact("eventName", "level_start"),
        ],
      },
    },
    limit: "250000",
  };
  return decode(
    await post(
      "https://analyticsdata.googleapis.com/v1beta/properties/" +
        c.property +
        ":runReport",
      JSON.stringify(payload),
      token,
    ),
    date,
  );
}
export async function sync(env: Bindings) {
  const db = env.DB,
    c = connection(env),
    now = Date.now();
  const acquired = await db
    .prepare(
      "INSERT INTO analytics_runs(scope,started) VALUES(?,?) ON CONFLICT(scope) DO UPDATE SET started=excluded.started,finished=NULL WHERE finished IS NOT NULL OR started<?",
    )
    .bind(c.scope, now, now - 10 * 60000)
    .run();
  if (!acquired.meta.changes) return;
  let error: string | null = null;
  try {
    const token = await access(c);
    const days = Array.from({ length: 28 }, (_, i) => dateKey(now - i * day));
    const old = (
      await db
        .prepare("SELECT day,fetched FROM analytics_days WHERE scope=?")
        .bind(c.scope)
        .all<{ day: string; fetched: number }>()
    ).results;
    const changes = [];
    const pending = days.filter(
      (date, i) =>
        i < 4 ||
        !old.some(
          (r) =>
            r.day === date &&
            r.fetched >= Date.parse(date + "T00:00:00+09:00") + 4 * day,
        ),
    );
    for (const date of pending.slice(0, 9)) {
      const points = await getDay(c, date, token);
      const payload = JSON.stringify(points);
      if (new TextEncoder().encode(payload).length > 1800000)
        throw Error("oversized day");
      changes.push(
        db
          .prepare(
            "INSERT INTO analytics_days(scope,day,fetched,payload) VALUES(?,?,?,?) ON CONFLICT(scope,day) DO UPDATE SET fetched=excluded.fetched,payload=excluded.payload WHERE fetched<excluded.fetched",
          )
          .bind(c.scope, date, now, payload),
      );
    }
    await db.batch(changes);
  } catch (e) {
    error =
      e instanceof Error && /^Google HTTP \d{3}$/.test(e.message)
        ? e.message
        : "incomplete";
  }
  await db
    .prepare(
      "UPDATE analytics_runs SET finished=?,error=? WHERE scope=? AND started=?",
    )
    .bind(Date.now(), error, c.scope, now)
    .run();
  if (error) throw Error(error);
}
function readPoints(payload: string): unknown {
  return JSON.parse(payload);
}
export async function load(env: Bindings) {
  const { scope } = connection(env);
  const db = env.DB;
  const rows = await db
    .prepare(
      "SELECT day,fetched,payload FROM analytics_days WHERE scope=? ORDER BY day DESC LIMIT 28",
    )
    .bind(scope)
    .all<{ day: string; fetched: number; payload: string }>();
  const launches = (
    await db
      .prepare("SELECT path,launched FROM game_launches WHERE scope=?")
      .bind(scope)
      .all()
  ).results;
  const last = await db
    .prepare("SELECT started,finished,error FROM analytics_runs WHERE scope=?")
    .bind(scope)
    .first<{
      started: number;
      finished: number | null;
      error: string | null;
    }>();
  const running =
    last?.finished === null && last.started > Date.now() - 10 * 60000;
  return {
    days: rows.results.map(({ day, fetched, payload }) => ({
      day,
      fetched,
      points: readPoints(payload),
    })),
    launches,
    error:
      last?.error ?? (last?.finished === null && !running ? "timeout" : null),
    running,
  };
}
