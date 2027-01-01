import {
  dateKey,
  jstMidnight,
  shifted,
} from "@business-console/contracts/time";
import {
  day,
  hour,
  type Snapshot,
} from "@business-console/contracts/analytics";

const asHour = (time: Date) =>
  new Date(Math.floor(time.getTime() / hour) * hour);
const later = (a: Date, b: Date) => (a > b ? a : b);

export function lastFetch(days: Snapshot["days"]) {
  return days.reduce<Date | undefined>(
    (last, d) => (last ? later(last, d.fetched) : d.fetched),
    undefined,
  );
}

export function compare(data: Snapshot, hours: number, initial: boolean) {
  const latest = data.days[0];
  const fetched = lastFetch(data.days);
  if (!latest || !fetched) return [];
  const normalEnd = shifted(asHour(fetched), -6, "hour");
  const firstDay = jstMidnight(
    data.days.reduce((first, d) => (d.day < first ? d.day : first), latest.day),
  );
  const lastDay = jstMidnight(latest.day);
  const points = data.days.flatMap((d) => d.points);
  const lastStart = points.reduce<Date | undefined>(
    (last, [at]) => (last ? later(last, at) : at),
    undefined,
  );
  // パスごとに期間がずれないよう、全ゲームに共通の終端を使う。
  const cutoff =
    initial || !lastStart ? normalEnd : later(normalEnd, asHour(lastStart));
  const latestHour = lastStart
    ? later(asHour(fetched), shifted(asHour(lastStart), 1, "hour"))
    : asHour(fetched);
  const coverage = new Map(
    data.days.map((d) => {
      const midnight = shifted(jstMidnight(d.day), 1, "day");
      const until =
        d.fetched.getTime() === fetched.getTime()
          ? cutoff
          : shifted(asHour(d.fetched), -6, "hour");
      return [d.day, until < midnight ? until : midnight] as const;
    }),
  );
  const paths = new Set([
    ...points.map((p) => p[1]),
    ...data.launches.map((l) => l.path),
  ]);
  const valid = (start: Date, stop: Date) => {
    if (stop > cutoff) return false;
    for (
      let t = jstMidnight(dateKey(start));
      t < stop;
      t = shifted(t, 1, "day")
    ) {
      const until = coverage.get(dateKey(t));
      if (!until || (until < stop && until < shifted(t, 1, "day")))
        return false;
    }
    return true;
  };
  const candidates = [...coverage.values()].sort(
    (a, b) => b.getTime() - a.getTime(),
  );
  const end = initial
    ? cutoff
    : (candidates.find((stop) =>
        valid(shifted(stop, -2 * hours, "hour"), stop),
      ) ??
      candidates.find((stop) => valid(shifted(stop, -hours, "hour"), stop)) ??
      cutoff);
  return [...paths]
    .map((path) => {
      const launched = data.launches.find((l) => l.path === path)?.launched;
      const daily = initial && launched == null;
      const start = initial
        ? (launched ?? firstDay)
        : shifted(end, -hours, "hour");
      const previousStart = shifted(start, -hours, "hour");
      const stop = daily
        ? shifted(lastDay, 1, "day")
        : shifted(start, hours, "hour");
      const interval = daily ? day : hour;
      if (!daily && !valid(start, stop))
        return {
          path,
          launched,
          reason: stop > end ? "集計待ち" : "期間外・欠測",
        } as const;
      const sources = new Map<string, number>();
      const showLatest = !initial && stop.getTime() === cutoff.getTime();
      const graphEnd = showLatest ? latestHour : stop;
      const provisionalFrom = showLatest ? normalEnd : undefined;
      const bins = Array.from(
        { length: (graphEnd.getTime() - start.getTime()) / interval },
        (_, i): number | null =>
          (daily && !coverage.has(dateKey(shifted(start, i, "day")))) ||
          (provisionalFrom !== undefined &&
            shifted(start, i, "hour") >= provisionalFrom) ||
          (launched != null && shifted(start, i + 1, "hour") <= launched)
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
          const i = Math.floor((time.getTime() - start.getTime()) / interval);
          bins[i] = (bins[i] ?? 0) + count;
          if (time >= stop) continue;
          total += count;
          sources.set(channel, (sources.get(channel) ?? 0) + count);
        } else if (time >= previousStart) previous += count;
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
          valid(previousStart, start) &&
          (previous > 0 || start <= normalEnd) &&
          (launched == null || launched <= previousStart)
            ? previous
            : null,
      };
    })
    .sort(
      (a, b) =>
        (b.total ?? -1) - (a.total ?? -1) || a.path.localeCompare(b.path),
    );
}
