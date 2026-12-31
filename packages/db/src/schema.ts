import type { Report } from "@business-console/contracts/google";
import type {
  DailyAudience,
  Point,
} from "@business-console/contracts/analytics";
import type {
  SiteReport,
  PageRow,
} from "@business-console/contracts/site-events";
import {
  sqliteTable,
  text,
  integer,
  real,
  primaryKey,
  foreignKey,
} from "drizzle-orm/sqlite-core";

export const publications = sqliteTable(
  "publications",
  {
    channel: text().notNull(),
    id: text().notNull(),
    target: text().notNull(),
    published: text().notNull(),
    url: text().notNull(),
  },
  (t) => [primaryKey({ columns: [t.channel, t.id] })],
);

export const observations = sqliteTable(
  "observations",
  {
    channel: text().notNull(),
    id: text().notNull(),
    name: text().notNull(),
    at: text().notNull(),
    value: real().notNull(),
    unit: text().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.channel, t.id, t.name, t.at, t.unit] }),
    foreignKey({
      columns: [t.channel, t.id],
      foreignColumns: [publications.channel, publications.id],
    }),
  ],
);

export const days = sqliteTable(
  "analytics_days",
  {
    scope: text().notNull(),
    day: text().notNull(),
    fetched: integer().notNull(),
    payload: text({ mode: "json" }).$type<Point[]>().notNull(),
  },
  (t) => [primaryKey({ columns: [t.scope, t.day] })],
);

export const runs = sqliteTable("analytics_runs", {
  scope: text().primaryKey(),
  started: integer().notNull(),
  finished: integer(),
  error: text(),
});

export const launches = sqliteTable(
  "game_launches",
  {
    scope: text().notNull(),
    path: text().notNull(),
    launched: integer().notNull(),
  },
  (t) => [primaryKey({ columns: [t.scope, t.path] })],
);

export const sites = sqliteTable("site_reports", {
  scope: text().primaryKey(),
  attempted: integer().notNull(),
  fetched: integer(),
  payload: text({ mode: "json" }).$type<
    NonNullable<SiteReport["snapshot"]>["rows"] | PageRow[]
  >(),
});

export const samples = sqliteTable(
  "monitor_samples",
  {
    scope: text().notNull(),
    kind: text({ enum: ["live", "bite", "booth"] }).notNull(),
    observed: integer().notNull(),
    payload: text(),
  },
  (t) => [primaryKey({ columns: [t.scope, t.kind, t.observed] })],
);

export const googleAccounts = sqliteTable(
  "google_accounts",
  {
    service: text({ enum: ["youtube", "adsense"] }).notNull(),
    id: text().notNull(),
    name: text().notNull(),
    zone: text().notNull(),
    credential: text().notNull(),
    attempted: integer(),
    fetched: integer(),
    report: text({ mode: "json" }).$type<Report>(),
  },
  (t) => [primaryKey({ columns: [t.service, t.id] })],
);

export const audienceDays = sqliteTable(
  "audience_days",
  {
    scope: text().notNull(),
    day: text().notNull(),
    fetched: integer().notNull(),
    payload: text({ mode: "json" }).$type<DailyAudience>().notNull(),
  },
  (t) => [primaryKey({ columns: [t.scope, t.day] })],
);
