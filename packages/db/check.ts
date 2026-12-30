import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import {
  generateSQLiteDrizzleJson,
  generateSQLiteMigration,
} from "drizzle-kit/api";
import { z } from "zod";
import { migrations } from "./migrations.ts";
import * as schema from "./src/schema.ts";

const base = process.env.MIGRATION_BASE;
const journalPath = "packages/db/migrations/meta/_journal.json";
const journal = z.object({
  entries: z.array(
    z.object({
      idx: z.int(),
      tag: z.string(),
      when: z.int(),
      version: z.string(),
      breakpoints: z.boolean(),
    }),
  ),
});
const { entries } = journal.parse(
  JSON.parse(readFileSync(journalPath, "utf8")),
);
if (base) {
  const changes = execFileSync(
    "git",
    [
      "diff",
      "--name-only",
      "--no-renames",
      "--diff-filter=MDT",
      base,
      "--",
      "packages/db/migrations",
    ],
    { encoding: "utf8" },
  )
    .trim()
    .split("\n")
    .filter((file) => file && file !== journalPath);
  assert.deepEqual(
    changes,
    [],
    "既存の SQL とスナップショットは変更できません。",
  );
  if (execFileSync("git", ["ls-tree", base, "--", journalPath]).length) {
    const previous = journal.parse(
      JSON.parse(
        execFileSync("git", ["show", base + ":" + journalPath], {
          encoding: "utf8",
        }),
      ),
    );
    assert.deepEqual(
      entries.slice(0, previous.entries.length),
      previous.entries,
      "適用済みの生成履歴が変更されています。",
    );
  }
}

const firstJournalMigration = 4;
assert.deepEqual(
  entries.map((e) => [e.idx, e.tag + ".sql"]),
  migrations
    .slice(firstJournalMigration - 1)
    .map(({ file }, i) => [i + firstJournalMigration, file]),
);
const latest = entries.at(-1);
assert(latest);
const file =
  "packages/db/migrations/meta/" +
  String(latest.idx).padStart(4, "0") +
  "_snapshot.json";
const saved: unknown = JSON.parse(readFileSync(file, "utf8"));
const current = generateSQLiteDrizzleJson(schema);
const definition = z.object({
  tables: z.unknown(),
  views: z.unknown(),
  enums: z.unknown(),
});
assert.deepEqual(
  definition.parse(saved),
  definition.parse(JSON.parse(JSON.stringify(await current))),
  "schema.ts から差分を生成してください。",
);

function structure(statements: string[], requireStrict: boolean) {
  const db = new DatabaseSync(":memory:");
  try {
    for (const statement of statements) db.exec(statement);
    const read = (sql: string) => db.prepare(sql).all();
    if (requireStrict)
      assert.deepEqual(
        read(
          "SELECT name FROM pragma_table_list WHERE type='table' AND name NOT LIKE 'sqlite_%' AND strict=0",
        ),
        [],
        "新規作成と再構築の SQL には STRICT が必要です。",
      );
    return {
      columns: read(
        "SELECT m.name,c.name AS col,upper(c.type) AS type,c.[notnull],c.dflt_value,c.pk,c.hidden FROM sqlite_schema m,pragma_table_xinfo(m.name) c WHERE m.type='table' AND m.name NOT LIKE 'sqlite_%' ORDER BY m.name,c.name",
      ),
      references: read(
        "SELECT m.name,f.* FROM sqlite_schema m,pragma_foreign_key_list(m.name) f WHERE m.type='table' ORDER BY m.name,f.id,f.seq",
      ),
      indexes: read(
        "SELECT m.name,i.name AS idx,i.[unique],i.origin,i.partial,x.seqno,x.name AS col,x.[desc],x.coll FROM sqlite_schema m,pragma_index_list(m.name) i,pragma_index_xinfo(i.name) x WHERE m.type='table' AND x.key=1 ORDER BY m.name,i.name,x.seqno",
      ),
      views: read(
        "SELECT name,sql FROM sqlite_schema WHERE type='view' ORDER BY name",
      ),
    };
  } finally {
    db.close();
  }
}
const declared = await generateSQLiteMigration(
  await generateSQLiteDrizzleJson({}),
  await current,
);
assert.deepEqual(
  structure(
    migrations.map((m) => m.sql),
    true,
  ),
  structure(declared, false),
);
console.log("スキーマと適用後の DB が一致しました。");
