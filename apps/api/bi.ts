import { manualHistory } from "@business-console/db";
import { alias } from "@business-console/contracts/social";
import { alignSeries } from "./timeline.ts";
import { ChartError } from "./chartSql.ts";
import { Hono } from "hono";
import { z } from "zod";
import {
  definition,
  type Definition,
  type Points,
  type SeriesItem,
  querySpec,
  tags,
  cardFilter,
  versions,
} from "@business-console/contracts/bi";
import {
  boardPage,
  streamChanges,
  dueQueries,
  saveQuery,
  deleteQuery,
  biHistory,
  beginQuery,
  finishQuery,
} from "@business-console/db";
import type { Bindings } from "./app.ts";
import { warehouse, WaitingForExport } from "./warehouse.ts";

const key = z.object({ id: z.uuid(), revision: z.uuid() });
export const bi = new Hono<{ Bindings: Bindings }>();
bi.get("/social-history", async (c) => {
  const account = alias.safeParse(c.req.query("account"));
  if (!account.success) return c.body(null, 400);
  return c.json(await manualHistory(c.env.DB, account.data));
});
bi.get("/cards", async (c) =>
  c.json(
    await boardPage(c.env.DB, {
      board: "",
      include: true,
      offset: 0,
    }),
  ),
);
bi.post("/cards", async (c) => {
  const raw: unknown = await c.req.json();
  const parsed = cardFilter.safeParse(raw);
  if (!parsed.success) return c.body(null, 400);
  return c.json(await boardPage(c.env.DB, parsed.data));
});
bi.post("/changes", async (c) => {
  const raw: unknown = await c.req.json();
  const parsed = versions.safeParse(raw);
  if (!parsed.success) return c.body(null, 400);
  return c.json(await streamChanges(c.env.DB, parsed.data));
});
bi.get("/history/:id", async (c) =>
  c.json(await biHistory(c.env.DB, c.req.param("id"))),
);
bi.post("/save", async (c) => {
  const input: unknown = await c.req.json();
  const body = z
    .strictObject({
      definition,
      tags: tags.optional(),
      previous: key.optional(),
    })
    .refine(
      ({ definition, tags: extra = [] }) =>
        !extra.includes(definition.board) &&
        tags.safeParse([definition.board, ...extra]).success,
    )
    .safeParse(input);
  if (!body.success) return c.body(null, 400);
  const saved = await saveQuery(
    c.env.DB,
    body.data.definition,
    body.data.previous,
    body.data.tags,
  );
  return saved ? c.json(saved) : c.body(null, 409);
});
bi.post("/delete", async (c) => {
  const input: unknown = await c.req.json();
  const body = key.safeParse(input);
  if (!body.success) return c.body(null, 400);
  return c.body(
    null,
    (await deleteQuery(c.env.DB, body.data.id, body.data.revision)) ? 204 : 409,
  );
});
function namedResult<T>(item: SeriesItem, get: () => T) {
  try {
    return get();
  } catch (error) {
    if (error instanceof ChartError)
      throw new ChartError(item.name + "　" + error.message);
    throw error;
  }
}
async function evaluate(
  db: Bindings["DB"],
  d: Definition,
  reader: () => ReturnType<typeof warehouse>,
) {
  if (d.source === "series") {
    const results: Points[] = [];
    let bytes = 0;
    if (d.series.some((s) => s.source === "d1")) {
      const { withPublications } = await import("./publicationSql.ts");
      await withPublications(db, (query) => {
        d.series.forEach((item, i) => {
          if (item.source === "d1")
            results[i] = namedResult(item, () => query(item.sql));
        });
      });
    }
    let execute: Awaited<ReturnType<typeof warehouse>> | undefined;
    for (const [i, item] of d.series.entries()) {
      if (item.source !== "bigquery") continue;
      execute ??= await reader();
      const result = await execute(item.sql).catch((error: unknown) => {
        if (error instanceof ChartError)
          throw new ChartError(item.name + "　" + error.message);
        throw error;
      });
      results[i] = result.data;
      bytes += result.bytes;
    }
    return { data: alignSeries(d, results), bytes, through: null };
  }
  if ("sql" in d) {
    if (d.source === "d1") {
      const { withPublications } = await import("./publicationSql.ts");
      return {
        data: await withPublications(db, (query) => query(d.sql)),
        through: null,
        bytes: 0,
      };
    }
    return (await reader())(d.sql);
  }
  return (await reader())(querySpec(d));
}
function connect(env: Bindings) {
  if (!env.BI_READER) throw new ChartError("BigQuery が接続されていません。");
  return warehouse(env.BI_READER);
}
bi.post("/preview", async (c) => {
  const input: unknown = await c.req.json();
  const body = definition.safeParse(input);
  if (!body.success) return c.body(null, 400);
  try {
    return c.json(await evaluate(c.env.DB, body.data, () => connect(c.env)));
  } catch (error) {
    if (error instanceof ChartError)
      return c.json({ message: error.message }, 422);
    return c.body(null, 502);
  }
});
async function refresh(
  env: Bindings,
  id: string,
  revision: string,
  reader: () => ReturnType<typeof warehouse>,
  due?: number,
) {
  const run = await beginQuery(env.DB, id, revision, Date.now(), due);
  if (!run) return false;
  let outcome;
  try {
    outcome = await evaluate(env.DB, run.spec, reader);
  } catch (error) {
    outcome = {
      failure:
        error instanceof ChartError
          ? error.message
          : error instanceof WaitingForExport
            ? "本日の GA4 出力を待っています。"
            : "集計に失敗しました。接続先と処理上限を確認してください。",
    };
  }
  await finishQuery(env.DB, run, outcome);
  return true;
}
bi.post("/run", async (c) => {
  const input: unknown = await c.req.json();
  const body = key.safeParse(input);
  if (!body.success) return c.body(null, 400);
  return c.body(
    null,
    (await refresh(c.env, body.data.id, body.data.revision, () =>
      connect(c.env),
    ))
      ? 204
      : 409,
  );
});
export async function scheduleBI(env: Bindings) {
  let client: ReturnType<typeof warehouse> | undefined;
  const reader = () => (client ??= connect(env));
  const due = await dueQueries(env.DB, Date.now());
  for (let i = 0; i < due.length; i += 3)
    await Promise.all(
      due
        .slice(i, i + 3)
        .map(({ id, revision, before }) =>
          refresh(env, id, revision, reader, before),
        ),
    );
}
