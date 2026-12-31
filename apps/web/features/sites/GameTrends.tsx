import { useEffect, useState, type PointerEvent } from "react";
import { dateKey, day, jst } from "@business-console/contracts/analytics";
import {
  gameTrendHistory,
  intervalLength,
  trendBins,
  type GameTrendHistory,
  type GameTrendRequest,
} from "@business-console/contracts/site-events";
import { formatCount } from "../../formatCount.ts";
import type { Periods } from "./compareRows.ts";
import "./gameTrends.css";

type Selection = GameTrendRequest & {
  comparable?: boolean;
  label: string;
  metric: 2 | 3;
  pinned: { path: string; pair: Periods | undefined }[];
};

export function GameTrendPanel(props: Selection) {
  const { interval, end, event, observedMinutes } = props;
  const [history, setHistory] = useState<GameTrendHistory>();
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      const response = await fetch("/api/pages/games/trend", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        redirect: "error",
        body: JSON.stringify({ interval, end, event, observedMinutes }),
        signal: controller.signal,
      });
      if (!response.ok) throw Error();
      const json: unknown = await response.json();
      const bins = gameTrendHistory.length(trendBins[interval] - 2).parse(json);
      if (!controller.signal.aborted) setHistory(bins);
    }
    void load().catch(() => {
      if (!controller.signal.aborted) setFailed(true);
    });
    return () => controller.abort();
  }, [interval, end, event, observedMinutes, retry]);
  if (failed)
    return (
      <div role="alert">
        推移を取得できませんでした。
        <button
          onClick={() => {
            setFailed(false);
            setRetry(retry + 1);
          }}
        >
          推移を再取得
        </button>
      </div>
    );
  if (!history) return <p role="status">過去の区間を取得中…</p>;
  return <GameTrends {...props} history={history} />;
}

function labelAt(start: number, duration: number) {
  const date = dateKey(start);
  if (duration === day) return date;
  if (duration > day) return date + "〜" + dateKey(start + duration - day);
  const time = jst(start + duration).slice(11);
  return (
    jst(start).replace("T", " ") + "〜" + (time === "00:00" ? "24:00" : time)
  );
}

type Point = number | undefined;
function delta(value: Point, previous: Point) {
  if (value === undefined || previous === undefined) return "—";
  const diff = value - previous;
  return (diff > 0 ? "+" : "") + formatCount(diff);
}

export function GameTrends({
  history,
  comparable = true,
  interval,
  end,
  observedMinutes,
  label,
  metric,
  pinned,
}: Selection & { history: GameTrendHistory }) {
  const duration = intervalLength(interval);
  const length = trendBins[interval];
  const [cursor, setCursor] = useState(length - 1);
  const unit = metric === 2 ? "回" : "人";
  const series = pinned.map(({ path, pair }) => ({
    path,
    values: [
      ...history.map(
        (bin) => bin.find((row) => row[0] === path)?.[metric === 2 ? 1 : 2],
      ),
      pair?.previous?.[metric],
      pair?.recent?.[metric],
    ],
  }));
  const peak = Math.max(
    1,
    ...series.flatMap((row) => row.values.map((value) => value ?? 0)),
  );
  const step = 10 ** Math.floor(Math.log10(peak));
  const ceiling = Math.ceil(peak / step) * step;
  const start = (i: number) => end - (length - i) * duration;
  const tick = (i: number) =>
    duration >= day
      ? dateKey(start(i)).slice(5).replace("-", "/")
      : jst(start(i)).slice(11);
  const x = (i: number) => (1000 * i) / (length - 1);
  const y = (value: number) => 100 - (100 * value) / ceiling;
  function selectPoint(e: PointerEvent<SVGSVGElement>) {
    const bounds = e.currentTarget.getBoundingClientRect();
    const fraction = (e.clientX - bounds.left) / bounds.width;
    setCursor(Math.round(Math.max(0, Math.min(1, fraction)) * (length - 1)));
  }
  const width =
    observedMinutes === undefined ? duration : observedMinutes * 60000;
  const range = labelAt(start(cursor), width);
  const span = {
    "30": "30 分ごと・12 時間",
    "60": "1 時間ごと・24 時間",
    "1440": "日別・14 日間",
    week: "週別・8 週間",
  }[interval];
  return (
    <>
      <div className="line">
        <h3>
          {label}の{metric === 2 ? "回数" : "人数"}の推移
        </h3>
        <span>
          {span}
          {observedMinutes && " · 各区間の最初の " + observedMinutes + " 分"}
        </span>
      </div>
      <div className="trend-cursor">
        <strong>{range}</strong>
        <small>日本時間 · 全グラフ共通</small>
        <input
          aria-label="推移の表示区間"
          aria-valuetext={range}
          type="range"
          min={0}
          max={length - 1}
          value={cursor}
          onChange={(e) => setCursor(e.target.valueAsNumber)}
        />
      </div>
      {series.map(({ path, values }) => {
        const value = values[cursor];
        return (
          <figure key={path}>
            <figcaption>
              <span>{path}</span>
              <b>
                {value === undefined ? "—" : formatCount(value) + " " + unit}
              </b>
              <small>
                前区間比{" "}
                {cursor === length - 1 && !comparable
                  ? "—"
                  : delta(value, values[cursor - 1])}
              </small>
            </figcaption>
            <div className="trend-plot">
              <div className="trend-axis">
                <span>{formatCount(ceiling)}</span>
                <span>0</span>
              </div>
              <svg
                role="img"
                aria-label={
                  path +
                  " " +
                  label +
                  "の推移。" +
                  values
                    .map(
                      (n, i) =>
                        labelAt(start(i), width) +
                        (n === undefined
                          ? " 未報告"
                          : " " + formatCount(n) + " " + unit),
                    )
                    .join("、")
                }
                viewBox="0 -5 1000 110"
                preserveAspectRatio="none"
                onPointerMove={selectPoint}
                onPointerDown={selectPoint}
              >
                {[0, 50, 100].map((n) => (
                  <line
                    key={n}
                    x1="0"
                    x2="1000"
                    y1={n}
                    y2={n}
                    stroke="var(--line)"
                  />
                ))}
                <line
                  x1={x(cursor)}
                  y1="0"
                  x2={x(cursor)}
                  y2="100"
                  stroke="var(--hint)"
                  strokeDasharray="4 4"
                />
                <path
                  d={values
                    .map((v, i) =>
                      v === undefined
                        ? ""
                        : (values[i - 1] === undefined ? "M" : "L") +
                          x(i) +
                          "," +
                          y(v),
                    )
                    .join(" ")}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.5"
                />
                {values.map((v, i) =>
                  v === undefined ? null : (
                    <line
                      key={i}
                      x1={x(i)}
                      x2={x(i)}
                      y1={y(v)}
                      y2={y(v)}
                      stroke="currentColor"
                      strokeLinecap="round"
                      strokeWidth={i === cursor ? 10 : 5}
                    />
                  ),
                )}
              </svg>
              <div className="trend-ticks">
                {[0, Math.floor(length / 2), length - 1].map((i) => (
                  <span key={i}>{tick(i)}</span>
                ))}
              </div>
            </div>
          </figure>
        );
      })}
      <small>「—」は集計行なし。記録のない区間は線をつなぎません。</small>
    </>
  );
}
