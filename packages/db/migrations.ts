import { readdirSync, readFileSync } from "node:fs";

const directory = new URL("./migrations/", import.meta.url);
export const migrations = readdirSync(directory)
  .filter((file) => file !== "meta")
  .sort()
  .map((file, index) => {
    const prefix = String(index + 1).padStart(4, "0");
    if (
      !file.startsWith(prefix + "_") ||
      !/^\d{4}_[a-z][a-z0-9_]*\.sql$/.test(file)
    )
      throw Error(
        file +
          " の連番またはファイル名が不正です。次の番号は " +
          prefix +
          " です。",
      );
    const sql = readFileSync(new URL(file, directory), "utf8");
    if (!sql.trim()) throw Error(file + " が空です。");
    return { file, sql };
  });
