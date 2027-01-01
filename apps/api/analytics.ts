import {
  dateKey,
  jstDay,
  type JstDay,
  jstMidnight,
  shifted,
} from "@business-console/contracts/time";
import {
  acquireSync,
  finishSync,
  fetchedDays,
  saveDay,
  gameHistory,
} from "@business-console/db";
import { importPKCS8, SignJWT } from "jose";
import { z } from "zod";
import type { Bindings } from "./app.ts";
import {
  hour,
  gamePath,
  storedPoint,
  type StoredPoint,
  type Snapshot,
} from "@business-console/contracts/analytics";
const property = z.object({
  property: z.string().regex(/^\d+$/),
  host: z.hostname(),
});
const config = property.extend({
  monitor: z
    .object({
      start: jstDay,
      booth: property.extend({
        start: jstDay,
        free: z.string().regex(/^\d+$/),
        paid: z.string().regex(/^\d+$/),
      }),
    })
    .optional(),
  sites: z.object({ blog: property, shop: property }).optional(),
  email: z.email(),
  key: z.string(),
});
export function connection(env: Bindings) {
  const c = config.parse(JSON.parse(env.ANALYTICS));
  return { ...c, scope: c.property + "@" + c.host };
}
type Config = ReturnType<typeof connection>;
export async function post(
  url: string,
  body: string | URLSearchParams,
  token?: string,
) {
  const res = await fetch(url, {
    method: "POST",
    redirect: "manual",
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
export async function access(c: Config) {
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
  return z.object({ access_token: z.string().min(1) }).parse(
    await post(
      url,
      new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
        assertion,
      }),
    ),
  ).access_token;
}
export const cell = z.object({ value: z.string() });
export const metadata = z.object({
  timeZone: z.literal("Asia/Tokyo"),
  subjectToThresholding: z.boolean().optional(),
  dataLossFromOtherRow: z.boolean().optional(),
  samplingMetadatas: z.array(z.unknown()).optional(),
});
const report = z.object({
  metadata,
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
export function decode(value: unknown, date: JstDay) {
  const { metadata: m, rowCount, rows } = report.parse(value);
  if (
    m.dataLossFromOtherRow ||
    m.subjectToThresholding ||
    m.samplingMetadatas?.length ||
    rowCount !== rows.length
  )
    throw new Error("incomplete");
  const points: StoredPoint[] = [];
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
      storedPoint.parse([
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
export async function getDay(c: Config, date: JstDay, token: string) {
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
          {
            filter: {
              fieldName: "pagePath",
              stringFilter: {
                matchType: "FULL_REGEXP",
                value: "/[A-Za-z0-9_-]+(/[A-Za-z0-9_-]+)*/?",
              },
            },
          },
        ],
      },
    },
    orderBys: ["dateHourMinute", "pagePath", "sessionDefaultChannelGroup"].map(
      (dimensionName) => ({ dimension: { dimensionName } }),
    ),
    limit: "5000",
  };
  const points: StoredPoint[] = [];
  let count: number | undefined;
  let bytes = 0;
  do {
    const result = report.parse(
      await post(
        "https://analyticsdata.googleapis.com/v1beta/properties/" +
          c.property +
          ":runReport",
        JSON.stringify({ ...payload, offset: String(points.length) }),
        token,
      ),
    );
    count ??= result.rowCount;
    if (result.rowCount !== count || (!result.rows.length && count))
      throw Error("incomplete");
    const page = decode({ ...result, rowCount: result.rows.length }, date);
    bytes += new TextEncoder().encode(JSON.stringify(page)).length;
    if (bytes > 300000 || points.length + page.length > count)
      throw Error("oversized day");
    points.push(...page);
  } while (points.length < count);
  return points;
}
export async function sync(env: Bindings) {
  const db = env.DB,
    c = connection(env),
    now = new Date();
  if (!(await acquireSync(db, c.scope, now, shifted(now, -10, "minute"))))
    return;
  let error: string | null = null;
  try {
    const token = await access(c);
    const days = Array.from({ length: 28 }, (_, i) =>
      dateKey(shifted(now, -i, "day")),
    );
    const old = await fetchedDays(db, c.scope);
    const failed: string[] = [];
    const pending = days.filter(
      (date, i) =>
        i < 4 ||
        !old.some(
          (r) =>
            r.day === date && r.fetched >= shifted(jstMidnight(date), 4, "day"),
        ),
    );
    const recent = pending.slice(0, 4);
    const older = pending.slice(4);
    const offset = older.length
      ? Math.floor(now.getTime() / hour) % older.length
      : 0;
    for (const date of [
      ...recent,
      ...older.slice(offset),
      ...older.slice(0, offset),
    ].slice(0, 9)) {
      try {
        const points = await getDay(c, date, token);
        await saveDay(db, {
          scope: c.scope,
          day: date,
          fetched: now,
          payload: points,
        });
      } catch (e) {
        if (e instanceof Error && /^Google HTTP (401|403|429)$/.test(e.message))
          throw e;
        failed.push(date);
      }
    }
    if (failed.length) error = failed.join(", ");
  } catch (e) {
    error =
      e instanceof Error && /^Google HTTP \d{3}$/.test(e.message)
        ? e.message
        : "incomplete";
  }
  await finishSync(db, c.scope, now, new Date(), error);
  if (error) throw Error(error);
}
export async function load(env: Bindings): Promise<Snapshot> {
  const { scope } = connection(env);
  const now = new Date();
  const { history, launches, last } = await gameHistory(
    env.DB,
    scope,
    dateKey(shifted(now, -27, "day")),
  );
  const running =
    last?.finished === null && last.started > shifted(now, -10, "minute");
  return {
    days: history.map(({ day, fetched, payload }) => ({
      day,
      fetched,
      points: payload.map(([at, path, source, count]) => [
        new Date(at),
        path,
        source,
        count,
      ]),
    })),
    launches,
    started: last?.started ?? null,
    error:
      last?.error ?? (last?.finished === null && !running ? "timeout" : null),
    running,
  };
}
