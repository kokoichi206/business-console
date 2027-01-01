import { useState, useEffect } from "react";
import {
  connections,
  videoStats,
  retention,
  videoPeriod,
  videoWindow,
  type Connections,
  type Comparison,
  type Upload,
  type VideoWindow,
  type VideoStats,
} from "@business-console/contracts/google";
import { jst, type CalendarDay } from "@business-console/contracts/time";
import { Choice } from "../../components/Choice.tsx";
import { formatCount } from "../../formatCount.ts";
import { request } from "./request.ts";

type Controls = {
  query: URLSearchParams;
  filter: (key: string, value: string) => void;
};
type Channel = {
  id: string;
  start: CalendarDay;
  comparison: Comparison;
  period: VideoWindow;
};
const labels = new Map([
  ["shorts", "Shorts"],
  ["videoOnDemand", "通常動画"],
  ["liveStream", "ライブ"],
]);
const order = [
  ["published", "公開が新しい順"],
  ["views", "再生回数"],
  ["engaged", "エンゲージビュー"],
  ["percentage", "平均視聴割合"],
  ["gained", "登録増加"],
  ["shares", "共有"],
] as const;

function Retention({
  video,
  id,
  period,
}: {
  video: Upload;
  id: string;
  period: VideoWindow;
}) {
  const [points, setPoints] = useState<[number, number][]>();
  const [failed, setFailed] = useState(false);
  const [index, setIndex] = useState(0);
  useEffect(() => {
    void request("/videos", {
      id,
      video: video.id,
      kind: "retention",
      window: period,
    })
      .then((raw) => setPoints(retention.parse(raw)))
      .catch(() => setFailed(true));
  }, [video.id, id, period]);
  if (failed) return <p role="alert">視聴維持率を取得できませんでした。</p>;
  if (!points) return <p>視聴維持率を取得中…</p>;
  const selected = points[index];
  if (!selected) return <p>この期間の視聴維持率は未報告です。</p>;
  const max = Math.max(1, ...points.map((p) => p[1]));
  const y = (v: number) => 116 - (110 * v) / max;
  const x = (v: number) => 4 + 592 * v;
  return (
    <figure className="retention">
      <figcaption>
        視聴維持率　約 {(selected[0] * video.duration).toFixed(1)} 秒時点　
        {(selected[1] * 100).toFixed(1)}%
      </figcaption>
      <svg
        viewBox="0 0 600 120"
        role="img"
        aria-label="再生位置ごとの視聴維持率"
      >
        <line
          x1="4"
          x2="596"
          y1={y(1)}
          y2={y(1)}
          stroke="var(--hint)"
          strokeDasharray="5 4"
        />
        <polyline
          points={points.map(([t, v]) => x(t) + "," + y(v)).join(" ")}
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
        />
        <line
          x1={x(selected[0])}
          x2={x(selected[0])}
          y1="0"
          y2="120"
          stroke="var(--hint)"
        />
        <circle
          cx={x(selected[0])}
          cy={y(selected[1])}
          r="4"
          fill="currentColor"
        />
      </svg>
      <input
        type="range"
        aria-label="再生位置"
        min="0"
        max={points.length - 1}
        value={index}
        onChange={(e) => setIndex(Number(e.target.value))}
      />
      <small>
        スライダーで場面を確認できます。破線は 100%。繰り返し視聴で 100%
        を超える場合があります。
      </small>
    </figure>
  );
}
function VideoList({
  id,
  comparison,
  start,
  period,
  query,
  filter,
  stats,
}: Channel & Controls & { stats: VideoStats[] }) {
  const formats = [...new Set(comparison.stats.map((r) => r.format))];
  const format = query.get("format");
  const sort = order.find(([k]) => k === query.get("rank"))?.[0] ?? "published";
  const rows = comparison.uploads
    .map((video) => {
      const result = stats.find((r) => r.id === video.id);
      const type =
        result?.format ??
        comparison.stats.find((r) => r.id === video.id)?.format;
      return { video, result, type };
    })
    .filter((r) => !format || !formats.includes(format) || r.type === format);
  if (sort !== "published")
    rows.sort((a, b) => (b.result?.[sort] ?? -1) - (a.result?.[sort] ?? -1));
  return (
    <>
      <div className="comparison-tools">
        <Choice
          choices={insertFormats(formats)}
          name="動画形式"
          value={format && formats.includes(format) ? format : ""}
          onChange={(v) => filter("format", v)}
        />
        <select
          aria-label="動画の並び順"
          value={sort}
          onChange={(e) => filter("rank", e.target.value)}
        >
          {order.map(([key, label]) => (
            <option value={key} key={key}>
              {label}
            </option>
          ))}
        </select>
      </div>
      <p>
        表示 {rows.length} 本中、実績あり {rows.filter((r) => r.result).length}{" "}
        本。平均視聴割合は完視聴率とは異なります。動画からの登録・解除とチャンネル全体の増減は別集計です。
      </p>
      <div className="videos">
        <div className="video-row video-head">
          <span>タイトル・公開日時（日本時間）</span>
          <span>再生回数</span>
          <span>平均視聴割合</span>
          <span>平均秒数</span>
          <span>登録 / 解除</span>
        </div>
        {rows.map(({ video, result: r, type }) => {
          const active = query.get("video") === video.id;
          const range = videoPeriod(video, period, start, comparison.through);
          return (
            <article key={video.id}>
              <button
                className="video-row"
                aria-expanded={active}
                onClick={() => filter("video", active ? "" : video.id)}
              >
                <span>
                  <strong>{video.title}</strong>
                  <small>
                    {jst(video.published).format("YYYY-MM-DD HH:mm")} ·{" "}
                    {video.duration} 秒 {type && (labels.get(type) ?? type)}
                  </small>
                </span>
                {r ? (
                  <>
                    <span>
                      <small>再生</small>
                      {formatCount(r.views)}
                    </span>
                    <span>
                      <small>平均割合</small>
                      {r.percentage.toLocaleString("ja-JP", {
                        maximumFractionDigits: 2,
                      })}
                      %
                    </span>
                    <span>
                      <small>平均秒数</small>
                      {r.seconds} 秒
                    </span>
                    <span>
                      <small>登録 / 解除</small>
                      {r.gained} / {r.lost}
                    </span>
                  </>
                ) : (
                  <span className="pending">
                    {range
                      ? "未報告"
                      : period !== "recent" && video.pacificDay < start
                        ? "比較対象外"
                        : "集計待ち"}
                  </span>
                )}
              </button>
              {active && (
                <div className="video-detail">
                  <div className="comparison-tools">
                    <a
                      href={"https://www.youtube.com/watch?v=" + video.id}
                      target="_blank"
                      rel="noreferrer"
                    >
                      動画を開く
                    </a>
                    <a
                      href={
                        "https://studio.youtube.com/video/" +
                        video.id +
                        "/analytics/hub_engagement"
                      }
                      target="_blank"
                      rel="noreferrer"
                    >
                      Studio で視聴継続率を確認
                    </a>
                  </div>
                  {range && (
                    <small>
                      対象期間 {range.start} 〜 {range.end}（米国太平洋時間）
                    </small>
                  )}
                  {r && (
                    <>
                      <div className="comparison-tools">
                        {[
                          ["エンゲージビュー", r.engaged],
                          ["高評価", r.likes],
                          ["コメント", r.comments],
                          ["共有", r.shares],
                        ].map(([name, value]) => (
                          <span key={name}>
                            {name} <b>{value?.toLocaleString("ja-JP")}</b>
                          </span>
                        ))}
                      </div>
                      <Retention video={video} id={id} period={period} />
                    </>
                  )}
                </div>
              )}
            </article>
          );
        })}
      </div>
    </>
  );
}
function insertFormats(formats: string[]): [string, string][] {
  return [
    ["", "すべて"],
    ...formats.map((v): [string, string] => [v, labels.get(v) ?? v]),
  ];
}
function PeriodList(props: Channel & Controls) {
  const { comparison, id, period } = props;
  const [stats, setStats] = useState<VideoStats[] | undefined>(
    period === "recent" ? comparison.stats : undefined,
  );
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (period === "recent") return;
    void request("/videos", { id, kind: "compare", window: period })
      .then((raw) => setStats(videoStats.array().parse(raw)))
      .catch(() => setFailed(true));
  }, [period, id]);
  if (failed) return <p role="alert">比較期間の実績を取得できませんでした。</p>;
  if (!stats) return <p>公開日ごとに集計中…</p>;
  return <VideoList {...props} stats={stats} />;
}
export function Videos({ query, filter }: Controls) {
  const [data, setData] = useState<Connections>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    void request("")
      .then((raw) => setData(connections.parse(raw)))
      .catch(() => setFailed(true));
  }, []);
  if (failed) return <p role="alert">動画の実績を取得できませんでした。</p>;
  if (!data) return <div className="loading" aria-label="動画を読み込み中" />;
  const accounts = data.accounts.filter((a) => a.service === "youtube");
  const selected =
    accounts.find((a) => a.id === query.get("channel")) ?? accounts[0];
  const report = selected?.report;
  const parsed = videoWindow.safeParse(query.get("period") ?? "recent");
  if (!parsed.success)
    return (
      <p role="alert">
        動画の集計期間が無効です。<a href="/videos">期間をリセット</a>
      </p>
    );
  const period = parsed.data;
  return (
    <section className="insights">
      <div className="line">
        <h1>YouTube 動画別の比較</h1>
        <a href="/connections">連携・更新</a>
      </div>
      {selected ? (
        <>
          <div className="comparison-tools">
            <Choice
              name="チャンネル"
              value={selected.id}
              choices={accounts.map((a) => [a.id, a.name])}
              onChange={(v) => filter("channel", v)}
            />
          </div>
          {selected.attempted?.getTime() !== selected.fetched?.getTime() && (
            <p role="alert">
              更新に失敗しました。前回取得した実績を表示します。
            </p>
          )}
          {report?.service === "youtube" && report.comparison ? (
            <>
              <small>
                直近のアップロード 50 件のうち公開動画が対象。
                {selected.fetched &&
                  jst(selected.fetched).format("YYYY-MM-DD HH:mm")}{" "}
                取得（日本時間）
              </small>
              <div className="comparison-tools">
                <Choice
                  name="動画の集計期間"
                  value={period}
                  choices={[
                    ["recent", "直近の実績"],
                    ["1", "公開翌日"],
                    ["7", "翌日から 7 日"],
                  ]}
                  onChange={(v) => filter("period", v)}
                />
              </div>
              <small>
                米国太平洋時間で {report.start} 〜{" "}
                {report.comparison.through ?? "未反映"}
                。公開日を除く比較は期間内の新作が対象で、公開直後からの 24
                時間とは異なります。
              </small>
              <PeriodList
                key={selected.id + period}
                id={selected.id}
                start={report.start}
                comparison={report.comparison}
                {...{ period, query, filter }}
              />
            </>
          ) : (
            <p>「連携・更新」でこのチャンネルを更新してください。</p>
          )}
        </>
      ) : (
        <p>YouTube チャンネルを連携すると投稿別の比較ができます。</p>
      )}
    </section>
  );
}
