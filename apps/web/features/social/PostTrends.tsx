import type { Observation } from "./manual.ts";
import { z } from "zod";
import { useState } from "react";
import {
  checkpoint,
  type Sample,
  type Publication,
} from "@business-console/contracts/social";
import { Choice } from "../../components/Choice.tsx";
import { checkpointNote, checkpoints, clickRate, date } from "./History.tsx";
import "../../bi.css";
import "./postTrends.css";

const metrics = {
  impression_count: "表示回数",
  url_link_clicks: "URL クリック",
  ctr: "クリック率",
  engagements: "反応",
  like_count: "いいね",
  retweet_count: "再投稿",
  user_profile_clicks: "プロフィール",
  reply_count: "返信",
  quote_count: "引用",
  bookmark_count: "ブックマーク",
};
const metricChoice = z.custom<keyof typeof metrics>(
  (value) => typeof value === "string" && Object.hasOwn(metrics, value),
);
type Metric = keyof typeof metrics;
type Series = { post: Publication; samples: Sample[] };
const hour = 3600000;
const colors = [
  "var(--action)",
  "light-dark(#5147b3,#bcb6ff)",
  "light-dark(#ad4807,#ffba80)",
  "light-dark(#9f356d,#ff9ed4)",
];
function measure(row: Sample | undefined, metric: Metric) {
  return metric === "ctr"
    ? clickRate(row?.metrics)
    : (row?.metrics?.[metric] ?? null);
}
function missingReason(row: Sample | undefined, metric: Metric) {
  if (!row?.metrics) return null;
  if (metric !== "ctr") return "指標未取得";
  const { impression_count: views, url_link_clicks: clicks } = row.metrics;
  if (views === 0) return "表示 0 回";
  if (views === undefined)
    return clicks === undefined ? "両方未取得" : "表示数未取得";
  return "クリック数未取得";
}
function format(value: number | null, metric: Metric) {
  return value === null
    ? "—"
    : metric === "ctr"
      ? value.toFixed(2) + "%"
      : value.toLocaleString("ja-JP");
}
function elapsed(ms: number) {
  const minutes = Math.floor(ms / 60000);
  return Math.floor(minutes / 60) + " 時間 " + (minutes % 60) + " 分";
}
function letter(i: number) {
  return String.fromCharCode(65 + i);
}
function badge(i: number) {
  return (
    <span className="trend-letter" style={{ background: colors[i] }}>
      {letter(i)}
    </span>
  );
}
type Point = {
  at: number;
  delta: number;
  value: number;
  series: number;
  start: boolean;
  mark: string;
  source: string;
};
function mark(row: Observation | undefined, metric: Metric) {
  return row?.rounded?.some((k) =>
    metric === "ctr"
      ? k === "impression_count" || k === "url_link_clicks"
      : k === metric,
  )
    ? "≈ "
    : "";
}
function source(row: Observation) {
  return row.manual === "x_public"
    ? "公開画面"
    : row.manual
      ? "管理画面"
      : "API";
}
function pointsFor(
  { post, samples }: Series,
  series: number,
  metric: Metric,
  end: number,
) {
  const published = post.published;
  const points: Point[] = [];
  if (published === null) return points;
  let start = true;
  for (const row of samples) {
    const delta = row.at - published;
    if (delta > end) break;
    const value = measure(row, metric);
    if (value !== null)
      points.push({
        delta,
        at: row.at,
        value,
        series,
        start,
        mark: mark(row, metric),
        source: source(row),
      });
    start = value === null;
  }
  return points;
}

function Timeline({
  lines,
  metric,
  span,
}: {
  lines: Point[][];
  metric: Metric;
  span: number;
}) {
  const [active, setActive] = useState<number>();
  const points = lines.flat().sort((a, b) => a.delta - b.delta);
  const first = points[0],
    last = points.at(-1);
  if (!first || !last)
    return (
      <p className="trend-empty">この期間の実測値なし（{metrics[metric]}）</p>
    );
  const peak = Math.max(...points.map((p) => p.value));
  const unit = metric === "ctr" ? 0.01 : 1;
  const step = Math.max(unit, 10 ** Math.floor(Math.log10(peak / 4)));
  const top = Math.max(1, Math.ceil(peak / (4 * step))) * 4 * step;
  const left = span ? 0 : Math.floor(first.delta / hour);
  const right = span || Math.max(left + 1, Math.ceil(last.delta / hour));
  const x = (p: Point) => (100 * (p.delta / hour - left)) / (right - left);
  const y = (p: Point) => 100 * (1 - p.value / top);
  const index = active ?? points.length - 1;
  const current = points[index] ?? last;
  const description =
    letter(current.series) +
    " · " +
    elapsed(current.delta) +
    "後 · " +
    date(current.at) +
    " · " +
    current.mark +
    format(current.value, metric) +
    " · " +
    current.source;
  return (
    <>
      <div className="trend-frame">
        <div
          className="trend-plot"
          onPointerMove={(e) => {
            const box = e.currentTarget.getBoundingClientRect();
            const distance = (p: Point) =>
              Math.hypot(
                (box.width * x(p)) / 100 + box.left - e.clientX,
                (box.height * y(p)) / 100 + box.top - e.clientY,
              );
            const closest = points.reduce((best, p) =>
              distance(p) < distance(best) ? p : best,
            );
            setActive(points.indexOf(closest));
          }}
        >
          {[0, 1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="trend-rule"
              style={{ bottom: i * 25 + "%" }}
            >
              <span>
                {((i * top) / 4).toLocaleString("ja-JP", {
                  maximumFractionDigits: 2,
                })}
                {metric === "ctr" ? "%" : ""}
              </span>
            </div>
          ))}
          {[0, 1, 2, 3, 4].map((i) => (
            <small
              className="trend-tick"
              key={i}
              style={{ left: i * 25 + "%" }}
            >
              {left + ((right - left) * i) / 4}h
            </small>
          ))}
          <svg
            role="img"
            aria-label={metrics[metric] + " の推移（公開からの経過時間）"}
            width="100%"
            height="100%"
          >
            <svg
              viewBox="0 0 100 100"
              preserveAspectRatio="none"
              overflow="visible"
            >
              {lines.map((line, i) => (
                <path
                  key={i}
                  d={line
                    .map((p) => (p.start ? "M" : "L") + x(p) + " " + y(p))
                    .join(" ")}
                  fill="none"
                  stroke={colors[i]}
                  strokeWidth="2.5"
                  vectorEffect="non-scaling-stroke"
                />
              ))}
            </svg>
            {points.map((p) => (
              <circle
                key={p.series + "-" + p.at}
                cx={x(p) + "%"}
                cy={y(p) + "%"}
                r={points.length > 100 ? 1.8 : 3.5}
                stroke={colors[p.series]}
                fill={p.mark ? "var(--bg)" : colors[p.series]}
              />
            ))}
            <line
              x1={x(current) + "%"}
              x2={x(current) + "%"}
              y1="0"
              y2="100%"
              stroke="var(--hint)"
              strokeDasharray="3 4"
            />
            <circle
              cx={x(current) + "%"}
              cy={y(current) + "%"}
              r="6"
              fill={colors[current.series]}
              stroke="var(--bg)"
              strokeWidth="2"
            />
          </svg>
        </div>
      </div>
      <div className="trend-readout">
        <output>{description}</output>
        {points.length > 1 && (
          <input
            aria-label="実測点を選択"
            aria-valuetext={description}
            type="range"
            min={0}
            max={points.length - 1}
            value={index}
            onChange={(e) => setActive(e.target.valueAsNumber)}
          />
        )}
      </div>
    </>
  );
}

export function PostTrends({ reports }: { reports: Series[] | undefined }) {
  const [metric, setMetric] = useState<Metric>("impression_count");
  const [period, setPeriod] = useState("0");
  if (!reports?.length) return <p>観測履歴を読み込み中…</p>;
  const span = Number(period);
  const lines = reports.map((r, i) =>
    pointsFor(r, i, metric, span ? span * hour : Infinity),
  );
  return (
    <div className="post-trends">
      <div className="line">
        <label>
          指標
          <select
            value={metric}
            onChange={(e) => setMetric(metricChoice.parse(e.target.value))}
          >
            {Object.entries(metrics).map(([k, name]) => (
              <option key={k} value={k}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <Choice
          name="公開後の表示期間"
          value={period}
          choices={[
            ["0", "全期間"],
            ["24", "24 時間"],
            ["48", "48 時間"],
            ["168", "7 日"],
          ]}
          onChange={setPeriod}
        />
      </div>
      <article>
        <h2>{metrics[metric]}の推移</h2>
        <div className="trend-legend">
          {reports.map(({ post, samples }, i) => {
            const last = lines[i]?.at(-1);
            const latest = samples.at(-1);
            return (
              <div key={post.external_key}>
                <div className="line">
                  {badge(i)}
                  <strong>
                    {last?.mark}
                    {format(last?.value ?? null, metric)}
                  </strong>
                </div>
                <small>
                  {last ? elapsed(last.delta) + "後" : "期間内の計測なし"}
                </small>
                <details>
                  <summary>{post.text || post.external_key}</summary>
                  <p>{post.text}</p>
                  <small>{post.external_key}</small>
                  {post.post_id && (
                    <a href={"https://x.com/i/status/" + post.post_id}>
                      X で開く
                    </a>
                  )}
                </details>
                <small>公開 {date(post.published)}</small>
                {latest?.error && (
                  <small>
                    直近の取得に失敗 · {date(latest.at)} · {latest.error}
                  </small>
                )}
              </div>
            );
          })}
        </div>
        <Timeline
          key={metric + period}
          lines={lines}
          metric={metric}
          span={span}
        />
        <p>
          横軸は公開からの経過時間です。各投稿の数値は表示期間内の最後の実測値です。
        </p>
      </article>
      <article>
        <h2>初動の比較 · {metrics[metric]}</h2>
        <div
          className="bi-scroll"
          role="region"
          aria-label="公開後の定点比較"
          tabIndex={0}
        >
          <table>
            <thead>
              <tr>
                <th scope="col">公開後</th>
                {reports.map(({ post }, i) => (
                  <th key={post.external_key} scope="col">
                    {badge(i)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {checkpoints.map((h) => {
                const cells = reports.map(({ post, samples }) => {
                  const row =
                    post.published === null
                      ? undefined
                      : checkpoint(post.published, samples, h);
                  const value = measure(row, metric);
                  return {
                    value,
                    prefix: mark(row, metric),
                    reason: value === null ? missingReason(row, metric) : null,
                  };
                });
                const max = Math.max(...cells.map(({ value }) => value ?? 0));
                return (
                  <tr key={h}>
                    <th scope="row">{h} 時間</th>
                    {cells.map(({ value: v, reason, prefix }, i) => (
                      <td key={i}>
                        {v !== null && max > 0 && (
                          <span
                            className="trend-bar"
                            style={{
                              width: (100 * v) / max + "%",
                              background: colors[i],
                            }}
                          />
                        )}
                        <b>
                          {prefix}
                          {format(v, metric)}
                        </b>
                        {reason && <small>{reason}</small>}
                      </td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p>
          {checkpointNote}
          「—」だけの欄には対象の観測がありません。後から取得できた値は折れ線で確認できます。棒の長さは行内の最大値を基準にしています。
        </p>
      </article>
    </div>
  );
}
