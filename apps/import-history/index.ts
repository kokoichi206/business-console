import Papa from "papaparse";
import { readFileSync, writeFileSync } from "node:fs";
import { observations, importSql } from "./convert.ts";
const [account, handle, target, publications, ...files] = process.argv.slice(2);
if (!account || !handle || !target || !publications || !files.length)
  throw Error("account handle output.sql publications.csv input.csv ...");
const rows = observations(
  files.map((file) => readFileSync(file, "utf8")),
  handle,
);
const list = Papa.parse<Record<string, string>>(
  readFileSync(publications, "utf8"),
  { header: true, skipEmptyLines: true },
);
if (list.errors.length) throw Error("投稿一覧の形式が不正です");
for (const row of rows) {
  const matches = list.data.filter(
    (r) =>
      r.媒体 === "X" &&
      r.アカウント === "@" + handle &&
      r["投稿 ID"] === row.post_id &&
      r.状態 === "公開",
  );
  const entry = matches[0];
  if (matches.length !== 1 || !entry?.タイトルまたは書き出し)
    throw Error("公開投稿を一意に照合できません");
  row.title = entry.タイトルまたは書き出し;
}
writeFileSync(target, importSql(account, rows), { flag: "wx", mode: 0o600 });
console.log({
  posts: new Set(rows.map((r) => r.post_id)).size,
  observations: new Set(rows.map((r) => [r.post_id, r.at].join(":"))).size,
  records: rows.length,
});
