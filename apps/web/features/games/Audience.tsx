import { useEffect, useState } from "react";
import {
  audienceHistory,
  type AudienceHistory,
} from "@business-console/contracts/analytics";
import {
  dateKey,
  jst,
  jstMidnight,
  shifted,
  type JstDay,
} from "@business-console/contracts/time";
import { RefreshButton } from "../../components/RefreshButton.tsx";
import { formatCount } from "../../formatCount.ts";
import { TrendPlot } from "../sites/TrendPlot.tsx";
import "./audience.css";

async function requestHistory(refresh: boolean, signal?: AbortSignal) {
  const response = await fetch("/api/analytics/audience", {
    redirect: "error",
    signal: signal ?? null,
    ...(refresh
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: "{}",
        }
      : {}),
  });
  if (!response.ok) throw Error();
  const json: unknown = await response.json();
  return audienceHistory.nullable().parse(json);
}
export function Audience() {
  const [history, setHistory] = useState<AudienceHistory | null>();
  const [busy, setBusy] = useState(true);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    void requestHistory(false, controller.signal)
      .then((rows) => {
        if (!controller.signal.aborted) setHistory(rows);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      })
      .finally(() => {
        if (!controller.signal.aborted) setBusy(false);
      });
    return () => controller.abort();
  }, []);
  async function refresh() {
    setBusy(true);
    setFailed(false);
    try {
      setHistory(await requestHistory(true));
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="audience">
      <div className="line">
        <h2>DAU と再訪</h2>
        {history !== null && (
          <RefreshButton
            busy={busy}
            target="DAU と再訪"
            onClick={() => void refresh()}
          />
        )}
      </div>
      {failed && <p role="alert">日別の利用者を取得できませんでした。</p>}
      {history === null && <p>GA4 が未接続です。</p>}
      {history?.length === 0 && (
        <p>
          保存済みの利用者データがありません。「更新」で GA4 から取得できます。
        </p>
      )}
      {history && history.length > 0 && <AudienceCharts history={history} />}
    </section>
  );
}

export function repeatPercent(
  before: number | undefined,
  current: number | undefined,
  union: number | null | undefined,
) {
  if (!before || current === undefined || union == null) return;
  const both = before + current - union;
  // GA4 の推定誤差で集合の人数が矛盾する場合は割合を表示しない。
  if (both < 0 || both > Math.min(before, current)) return;
  return (100 * both) / before;
}

export function AudienceCharts({ history }: { history: AudienceHistory }) {
  const [selected, setSelected] = useState<string>();
  const [focusDate, setFocusDate] = useState<JstDay>();
  const first = history.at(0),
    latest = history.at(-1);
  if (!first || !latest) return null;
  const end = jstMidnight(latest.day);
  const length = Math.min(
    28,
    Math.max(7, 1 + jst(end).diff(jst(jstMidnight(first.day)), "day")),
  );
  const dayAt = (i: number) => shifted(end, i + 1 - length, "day");
  const dates = Array.from({ length }, (_, i) => dateKey(dayAt(i)));
  const byDay = new Map(history.map((r) => [r.day, r.payload]));
  const series = dates.map((d) => byDay.get(d));
  const cursor =
    focusDate && dates.includes(focusDate)
      ? dates.indexOf(focusDate)
      : length - 1;
  const paths = [
    ...new Set(
      series
        .toReversed()
        .flatMap(
          (row) =>
            row?.games
              .toSorted((a, b) => b.total - a.total)
              .map((g) => g.path) ?? [],
        ),
    ),
  ];
  const path = selected && paths.includes(selected) ? selected : paths[0];
  const gameAt = (date: JstDay) =>
    byDay.get(date)?.games.find((g) => g.path === path);
  const games = dates.map(gameAt);
  const repeat = (lag: 1 | 7) =>
    dates.map((d, i) =>
      repeatPercent(
        gameAt(dateKey(shifted(jstMidnight(d), -lag, "day")))?.total,
        games[i]?.total,
        lag === 1 ? games[i]?.unionYesterday : games[i]?.unionWeekAgo,
      ),
    );
  function chart(
    title: string,
    values: (number | undefined)[],
    percent = false,
  ) {
    const format = (v: number | undefined) =>
      v === undefined
        ? "—"
        : percent
          ? v.toFixed(1) + "%"
          : formatCount(v) + " 人";
    const max = Math.max(1, ...values.map((v) => v ?? 0));
    const step = 10 ** Math.floor(Math.log10(max));
    const ceiling = Math.ceil(max / step) * step;
    return (
      <figure>
        <figcaption>
          <span>{title}</span>
          <b>{format(values[cursor])}</b>
        </figcaption>
        <TrendPlot
          values={values}
          ceiling={ceiling}
          cursor={cursor}
          setCursor={(i) => setFocusDate(dates[i])}
          tick={(i) => jst(dayAt(i)).format("MM/DD")}
          description={
            title +
            "の推移。" +
            values.map((v, i) => dates[i] + " " + format(v)).join("、")
          }
        />
      </figure>
    );
  }
  return (
    <div className="game-trends">
      <small>
        {jst(latest.fetched).format("YYYY-MM-DD HH:mm")} 取得（日本時間） ·
        直近の数値は変わることがあります。
      </small>
      <div className="trend-cursor">
        <strong>{dates[cursor]}</strong>
        <small>全グラフ共通 · 日別</small>
        <input
          type="range"
          min="0"
          max={length - 1}
          value={cursor}
          aria-label="利用者の表示日"
          aria-valuetext={dates[cursor]}
          onChange={(e) => setFocusDate(dates[e.target.valueAsNumber])}
        />
      </div>
      <div className="audience-charts">
        {chart(
          "サイト DAU",
          series.map((r) => r?.site.active),
        )}
        {chart(
          "サイト再訪者の割合",
          series.map((r) =>
            r?.site.active && r.returning && r.returning.active <= r.site.active
              ? (100 * r.returning.active) / r.site.active
              : undefined,
          ),
          true,
        )}
      </div>
      <small>
        過去のセッションがあるアクティブユーザーの割合です。同日中の再訪も含みます。全ゲームの開始人数は{" "}
        {series[cursor]?.players
          ? formatCount(series[cursor].players.total) + " 人"
          : "—"}{" "}
        です。
      </small>
      {path && (
        <>
          <h3>ゲーム別 · {path}</h3>
          <div
            className="audience-paths"
            role="group"
            aria-label="利用者を比較するゲーム"
          >
            {paths.map((p) => (
              <button
                key={p}
                aria-pressed={p === path}
                onClick={() => setSelected(p)}
              >
                {p}
              </button>
            ))}
          </div>
          <div className="audience-charts">
            {chart(
              "開始人数",
              games.map((g) => g?.total),
            )}
            {chart(
              "開始したアクティブ人数",
              games.map((g) => g?.active),
            )}
            {chart("前日からの再プレイ率（推定）", repeat(1), true)}
            {chart("7 日前からの再プレイ率（推定）", repeat(7), true)}
          </div>
          <small>
            前日または 7{" "}
            日前にこのゲームを開始した人のうち、選択日にも開始した人の割合です。初回以外の人も含みます。
          </small>
        </>
      )}
      <small>
        「—」は未報告、分母が 0、または GA4 の推定誤差で計算できない値です。
      </small>
    </div>
  );
}
