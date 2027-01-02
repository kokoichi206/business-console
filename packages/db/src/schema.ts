import type { Publication as SocialPublication } from "@business-console/contracts/social";
import type { Publication } from "@business-console/contracts/publications";
import type { JstDay, UtcTimestamp } from "@business-console/contracts/time";
import type { Report } from "@business-console/contracts/google";
import type {
  DailyAudience,
  StoredPoint,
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
  uniqueIndex,
  index,
  foreignKey,
} from "drizzle-orm/sqlite-core";

export const publications = sqliteTable(
  "publications",
  {
    channel: text().notNull(),
    id: text().notNull(),
    target: text().notNull(),
    published: text().$type<Publication["published"]>().notNull(),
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
    at: text().$type<UtcTimestamp>().notNull(),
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
    day: text().$type<JstDay>().notNull(),
    fetched: integer({ mode: "timestamp_ms" }).notNull(),
    payload: text({ mode: "json" }).$type<StoredPoint[]>().notNull(),
  },
  (t) => [primaryKey({ columns: [t.scope, t.day] })],
);

export const runs = sqliteTable("analytics_runs", {
  scope: text().primaryKey(),
  started: integer({ mode: "timestamp_ms" }).notNull(),
  finished: integer({ mode: "timestamp_ms" }),
  error: text(),
});

export const launches = sqliteTable(
  "game_launches",
  {
    scope: text().notNull(),
    path: text().notNull(),
    launched: integer({ mode: "timestamp_ms" }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.scope, t.path] })],
);

export const sites = sqliteTable("site_reports", {
  scope: text().primaryKey(),
  attempted: integer({ mode: "timestamp_ms" }).notNull(),
  fetched: integer({ mode: "timestamp_ms" }),
  payload: text({ mode: "json" }).$type<
    NonNullable<SiteReport["snapshot"]>["rows"] | PageRow[]
  >(),
});

export const samples = sqliteTable(
  "monitor_samples",
  {
    scope: text().notNull(),
    kind: text({ enum: ["live", "bite", "booth"] }).notNull(),
    observed: integer({ mode: "timestamp_ms" }).notNull(),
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
    attempted: integer({ mode: "timestamp_ms" }),
    fetched: integer({ mode: "timestamp_ms" }),
    report: text({ mode: "json" }).$type<Report>(),
  },
  (t) => [primaryKey({ columns: [t.service, t.id] })],
);

export const audienceDays = sqliteTable(
  "audience_days",
  {
    scope: text().notNull(),
    day: text().$type<JstDay>().notNull(),
    fetched: integer({ mode: "timestamp_ms" }).notNull(),
    payload: text({ mode: "json" }).$type<DailyAudience>().notNull(),
  },
  (t) => [primaryKey({ columns: [t.scope, t.day] })],
);

export const biQueries = sqliteTable("bi_queries", {
  id: text().primaryKey(),
  revision: text().notNull(),
  definition: text().notNull(),
  result: text(),
  updated: integer(),
  through: text(),
  attempted: integer(),
  failure: text(),
  lease: text(),
});
export const biQueryTags = sqliteTable(
  "bi_query_tags",
  {
    queryId: text()
      .notNull()
      .references(() => biQueries.id, { onDelete: "cascade" }),
    tag: text().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.queryId, t.tag] }),
    index("bi_tag_queries").on(t.tag, t.queryId),
  ],
);
export const biRuns = sqliteTable("bi_runs", {
  id: text().primaryKey(),
  queryId: text()
    .notNull()
    .references(() => biQueries.id, { onDelete: "cascade" }),
  started: integer().notNull(),
  finished: integer().notNull(),
  failure: text(),
  rows: integer(),
  bytes: integer(),
});

export const socialAccounts = sqliteTable("social_accounts", {
  account: text().primaryKey(),
  name: text().notNull(),
  organization: text().notNull(),
  channel: text().notNull().unique(),
  user: text().notNull().unique(),
  credential: text().notNull(),
  expires: text().notNull(),
  xCredential: text(),
  publish: integer({ mode: "boolean" }).notNull().default(false),
  collect: integer({ mode: "boolean" }).notNull().default(false),
});
export const socialPosts = sqliteTable(
  "social_posts",
  {
    id: text().primaryKey(),
    account: text()
      .notNull()
      .references(() => socialAccounts.account),
    external_key: text().notNull(),
    fingerprint: text().notNull(),
    created: integer().notNull(),
    text: text().notNull(),
    url: text(),
    metadata: text({ mode: "json" }).notNull(),
    scheduled: integer(),
    published: integer(),
    bufferId: text().unique(),
    post_id: text().unique(),
    status: text().$type<SocialPublication["status"]>().notNull(),
    next: integer(),
    failures: integer().notNull().default(0),
  },
  (t) => [
    uniqueIndex("social_key").on(t.account, t.external_key),
    index("social_due").on(t.next),
  ],
);
export const socialSamples = sqliteTable(
  "social_samples",
  {
    id: text()
      .notNull()
      .references(() => socialPosts.id),
    at: integer().notNull(),
    metrics: text({ mode: "json" }),
    error: text(),
    exported: integer(),
  },
  (t) => [primaryKey({ columns: [t.id, t.at] })],
);
export const manualObservations = sqliteTable(
  "social_manual",
  {
    account: text()
      .notNull()
      .references(() => socialAccounts.account),
    post_id: text().notNull(),
    title: text(),
    published: integer().notNull(),
    at: integer().notNull(),
    source: text().notNull(),
    resolution: text().notNull(),
    valuesJson: text().notNull(),
    imported: integer().notNull(),
    exported: integer(),
  },
  (t) => [
    primaryKey({
      columns: [t.account, t.post_id, t.at, t.source, t.resolution],
    }),
  ],
);
