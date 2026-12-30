import { execFileSync } from "node:child_process";
import { migrations } from "./migrations.ts";

const base = process.env.MIGRATION_BASE;
if (base) {
  const changed = execFileSync(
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
  ).trim();
  if (changed)
    throw Error(
      "既存の SQL は変更せず、新しい SQL を追加してください。\n" + changed,
    );
}
console.log(migrations.map(({ file }) => file).join("\n"));
