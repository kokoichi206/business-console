import type { PageRow } from "@business-console/contracts/site-events";

export type Periods = { recent?: PageRow; previous?: PageRow };
export function compareRows(rows: PageRow[]) {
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
