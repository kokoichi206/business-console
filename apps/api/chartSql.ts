import { points, readSql } from "@business-console/contracts/bi";

export class ChartError extends Error {}

// 入力は 1 つの副問い合わせに閉じ込める。複文は readSql で拒否する。
export function chartSelect(input: string) {
  return (
    "SELECT * FROM (\n" + readSql.parse(input) + "\n) AS chart_rows LIMIT 721"
  );
}
export function chartPoints(rows: unknown[][]) {
  if (rows.length > 720)
    throw new ChartError(
      "結果は 720 行までです。期間や LIMIT を見直してください。",
    );
  const labels = new Set<string>();
  return points.parse(
    rows.map((row) => {
      const [label, raw] = row.length === 1 ? ["合計", row[0]] : row;
      if (
        (row.length === 1 && rows.length !== 1) ||
        row.length > 2 ||
        (typeof label !== "string" && typeof label !== "number") ||
        String(label).length > 160 ||
        !(
          raw === null ||
          typeof raw === "number" ||
          (typeof raw === "string" &&
            raw.trim() !== "" &&
            Number.isFinite(Number(raw)))
        )
      ) {
        throw new ChartError(
          "ラベルと数値の 2 列、または数値 1 件を返してください。ラベルは 160 文字以内です。",
        );
      }
      if (labels.has(String(label)))
        throw new ChartError(
          "ラベルが重複しています。集計するか、区別できるラベルにしてください。",
        );
      labels.add(String(label));
      return { label: String(label), value: raw === null ? null : Number(raw) };
    }),
  );
}
