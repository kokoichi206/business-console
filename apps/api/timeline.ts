import type { Points, SeriesDefinition } from "@business-console/contracts/bi";
import { instant } from "@business-console/contracts/time";
import { ChartError } from "./chartSql.ts";

const jstOffset = 9 * 3600000;
function intervalStart(label: string, interval: number) {
  const local = /^\d{4}-\d\d-\d\d(?:[ T]\d\d:\d\d(?::\d\d(?:\.\d+)?)?)?$/.test(
    label,
  );
  const parsed = instant.safeParse(
    local
      ? (label.length === 10
          ? label + "T00:00:00"
          : label.replace(" ", "T") + (label.length === 16 ? ":00" : "")) +
          "+09:00"
      : label,
  );
  if (!parsed.success)
    throw new ChartError(
      "1 列目に日本時間の日付・日時、または時差付きの ISO 日時を指定してください。",
    );
  const at = parsed.data.getTime();
  if ((at + jstOffset) % (interval * 60000) !== 0)
    throw new ChartError("日時を選択した間隔の開始時刻に揃えてください。");
  return at;
}
export function alignSeries(def: SeriesDefinition, results: Points[]) {
  const times = new Set<number>();
  const columns = results.map((points, i) => {
    const values = new Map<number, number | null>();
    try {
      for (const { label, value } of points) {
        const at = intervalStart(label, def.interval);
        if (values.has(at))
          throw new ChartError(
            "同じ時刻が複数あります。SQL で集計してください。",
          );
        times.add(at);
        values.set(at, value);
      }
    } catch (error) {
      if (error instanceof ChartError)
        throw new ChartError(def.series[i]?.name + "　" + error.message);
      throw error;
    }
    return values;
  });
  if (!times.size) return { rows: [] };
  const first = Math.min(...times);
  const step = def.interval * 60000;
  const length = (Math.max(...times) - first) / step + 1;
  if (length > 720)
    throw new ChartError(
      "期間が 720 区間を超えます。期間か集計間隔を見直してください。",
    );
  return {
    rows: Array.from({ length }, (_, i) => {
      const at = first + i * step;
      return {
        label: new Date(at + jstOffset)
          .toISOString()
          .slice(0, def.interval === 1440 ? 10 : 16)
          .replace("T", " "),
        values: columns.map((c) => c.get(at) ?? null),
      };
    }),
  };
}
