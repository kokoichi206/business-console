import { Hono } from "hono";
import { z } from "zod";
import { definition } from "@business-console/contracts/bi";
import {
  boards,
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
bi.get("/cards", async (c) => c.json(await boards(c.env.DB)));
bi.get("/history/:id", async (c) =>
  c.json(await biHistory(c.env.DB, c.req.param("id"))),
);
bi.post("/save", async (c) => {
  const input: unknown = await c.req.json();
  const body = z
    .object({ definition, previous: key.optional() })
    .safeParse(input);
  if (!body.success) return c.body(null, 400);
  const saved = await saveQuery(
    c.env.DB,
    body.data.definition,
    body.data.previous,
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
bi.post("/preview", async (c) => {
  const input: unknown = await c.req.json();
  const body = definition.safeParse(input);
  if (!body.success) return c.body(null, 400);
  if (!c.env.BI_READER) return c.body(null, 503);
  try {
    return c.json(await (await warehouse(c.env.BI_READER))(body.data));
  } catch {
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
    outcome = await (await reader())(run.spec);
  } catch (error) {
    outcome = {
      failure:
        error instanceof WaitingForExport
          ? "本日の GA4 出力を待っています。"
          : "BigQuery の集計に失敗しました。権限や処理上限を確認してください。",
    };
  }
  await finishQuery(env.DB, run, outcome);
  return true;
}
bi.post("/run", async (c) => {
  const input: unknown = await c.req.json();
  const body = key.safeParse(input);
  if (!body.success) return c.body(null, 400);
  const secret = c.env.BI_READER;
  if (!secret) return c.body(null, 503);
  return c.body(
    null,
    (await refresh(c.env, body.data.id, body.data.revision, () =>
      warehouse(secret),
    ))
      ? 204
      : 409,
  );
});
export async function scheduleBI(env: Bindings, secret: string) {
  let client: ReturnType<typeof warehouse> | undefined;
  const reader = () => (client ??= warehouse(secret));
  const now = Date.now();
  const due = (await boards(env.DB)).flatMap(
    ({ id, revision, definition: { frequency }, attempted, failure }) => {
      const before =
        now - (failure ? Math.min(60, frequency) : frequency) * 60000 + 30000;
      return frequency && (!attempted || attempted <= before)
        ? [{ id, revision, before }]
        : [];
    },
  );
  for (let i = 0; i < due.length; i += 3)
    await Promise.all(
      due
        .slice(i, i + 3)
        .map(({ id, revision, before }) =>
          refresh(env, id, revision, reader, before),
        ),
    );
}
