import {
  dateKey,
  day,
  hour,
  type Snapshot,
} from "@business-console/contracts/analytics";
export function compare(data: Snapshot, hours: number, initial: boolean) {
  const latest = data.days[0];
  if (!latest) return [];
  const fetched = Math.max(...data.days.map((d) => d.fetched));
  const asHour = (time: number) => Math.floor(time / hour) * hour;
  const normalEnd = asHour(fetched) - 6 * hour;

  const firstDay = Date.parse(
    data.days.map((d) => d.day).sort()[0] + "T00:00:00+09:00",
  );
  const lastDay = Date.parse(latest.day + "T00:00:00+09:00");
  const points = data.days.flatMap((d) => d.points);
  const lastStart = points.reduce((last, [at]) => Math.max(last, at), 0);
  // パスごとに期間がずれないよう、全ゲームに共通の終端を使う。
  const cutoff = initial ? normalEnd : Math.max(normalEnd, asHour(lastStart));
  const coverage = new Map(
    data.days.map((d) => [
      d.day,
      Math.min(
        Date.parse(d.day + "T00:00:00+09:00") + day,
        d.fetched === fetched ? cutoff : asHour(d.fetched) - 6 * hour,
      ),
    ]),
  );
  const paths = new Set([
    ...points.map((p) => p[1]),
    ...data.launches.map((l) => l.path),
  ]);
  const valid = (start: number, stop: number) => {
    if (stop > cutoff) return false;
    for (
      let t = Date.parse(dateKey(start) + "T00:00:00+09:00");
      t < stop;
      t += day
    ) {
      const until = coverage.get(dateKey(t));
      if (until === undefined || until < Math.min(stop, t + day)) return false;
    }
    return true;
  };
  const candidates = [...coverage.values()].sort((a, b) => b - a);
  const end = initial
    ? cutoff
    : (candidates.find((stop) => valid(stop - 2 * hours * hour, stop)) ??
      candidates.find((stop) => valid(stop - hours * hour, stop)) ??
      cutoff);
  return [...paths]
    .map((path) => {
      const launched = data.launches.find((l) => l.path === path)?.launched;
      const daily = initial && launched == null;
      const start = initial ? (launched ?? firstDay) : end - hours * hour;
      const stop = daily ? lastDay + day : start + hours * hour;
      const interval = daily ? day : hour;
      if (!daily && !valid(start, stop))
        return {
          path,
          launched,
          reason: stop > end ? "集計待ち" : "期間外・欠測",
        } as const;
      const sources = new Map<string, number>();
      const showLatest = !initial && stop === cutoff;
      const graphEnd = showLatest
        ? Math.max(asHour(fetched), asHour(lastStart) + hour)
        : stop;
      const provisionalFrom = showLatest ? normalEnd : undefined;
      const bins = Array.from(
        { length: (graphEnd - start) / interval },
        (_, i): number | null =>
          (daily && !coverage.has(dateKey(start + i * day))) ||
          (provisionalFrom !== undefined &&
            start + i * interval >= provisionalFrom) ||
          (launched != null && start + (i + 1) * interval <= launched)
            ? null
            : 0,
      );
      let total = 0,
        previous = 0;
      for (const [time, game, channel, count] of points) {
        if (
          game !== path ||
          time >= graphEnd ||
          (launched != null && time < launched)
        )
          continue;
        if (time >= start) {
          const i = Math.floor((time - start) / interval);
          bins[i] = (bins[i] ?? 0) + count;
          if (time >= stop) continue;
          total += count;
          sources.set(channel, (sources.get(channel) ?? 0) + count);
        } else if (time >= start - hours * hour) previous += count;
      }
      return {
        path,
        launched,
        start,
        stop,
        total,
        bins,
        provisionalFrom,
        unreported: !initial && bins.slice(0, hours).every((n) => n === null),
        partialLaunch: !initial && launched != null && launched > start,
        daily,
        sources: [...sources].sort((a, b) => b[1] - a[1]),
        previous:
          !initial &&
          valid(start - hours * hour, start) &&
          (previous > 0 || start <= normalEnd) &&
          (launched == null || launched <= start - hours * hour)
            ? previous
            : null,
      };
    })
    .sort(
      (a, b) =>
        (b.total ?? -1) - (a.total ?? -1) || a.path.localeCompare(b.path),
    );
}
