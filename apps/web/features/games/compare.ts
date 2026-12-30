import {
  dateKey,
  day,
  hour,
  type Snapshot,
} from "@business-console/contracts/analytics";
export function compare(data: Snapshot, hours: number, initial: boolean) {
  const latest = data.days[0];
  if (!latest) return [];
  const cutoff =
    Math.floor(Math.max(...data.days.map((d) => d.fetched)) / hour) * hour -
    6 * hour;
  const availableDays = new Set(data.days.map((d) => d.day));
  const firstDay = Date.parse([...availableDays].sort()[0] + "T00:00:00+09:00");
  const lastDay = Date.parse(latest.day + "T00:00:00+09:00");
  const points = data.days.flatMap((d) => d.points);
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
      const d = data.days.find((d) => d.day === dateKey(t));
      if (
        !d ||
        d.fetched <
          Math.min(stop, Date.parse(d.day + "T00:00:00+09:00") + day) + 6 * hour
      )
        return false;
    }
    return true;
  };
  const candidates = data.days
    .map((d) =>
      Math.min(
        Date.parse(d.day + "T00:00:00+09:00") + day,
        Math.floor(d.fetched / hour) * hour - 6 * hour,
      ),
    )
    .sort((a, b) => b - a);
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
      if (launched != null && launched > start)
        return {
          path,
          launched,
          reason: "公開から " + hours + " 時間未満",
        } as const;
      const sources = new Map<string, number>();
      const bins = Array.from(
        { length: (stop - start) / interval },
        (_, i): number | null =>
          daily && !availableDays.has(dateKey(start + i * day)) ? null : 0,
      );
      let total = 0,
        previous = 0;
      for (const [time, game, channel, count] of points) {
        if (game !== path || time >= stop) continue;
        if (time >= start) {
          total += count;
          const i = Math.floor((time - start) / interval);
          bins[i] = (bins[i] ?? 0) + count;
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
        daily,
        sources: [...sources].sort((a, b) => b[1] - a[1]),
        previous:
          !initial &&
          valid(start - hours * hour, start) &&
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
