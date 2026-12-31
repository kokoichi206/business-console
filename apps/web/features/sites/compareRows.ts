import type { PageRow } from "@business-console/contracts/site-events";

export type TableRow =
  | PageRow
  | [
      path: string,
      event: "page_view",
      views: number,
      peak: number,
      side: "recent" | "previous",
      source: "live",
    ];
export type Periods = { recent?: TableRow; previous?: TableRow };
export function compareRows(rows: TableRow[]) {
  const byPath = new Map<string, Map<string, Periods>>();
  for (const row of rows) {
    const [path, event, , , period] = row;
    const events = byPath.get(path) ?? new Map<string, Periods>();
    const pair = events.get(event) ?? {};
    pair[period] = row;
    events.set(event, pair);
    byPath.set(path, events);
  }
  return byPath;
}
