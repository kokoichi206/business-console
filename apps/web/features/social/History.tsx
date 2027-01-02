import { useState } from "react";
import {
  checkpoint,
  type Publication,
  type Sample,
} from "@business-console/contracts/social";
export const checkpoints = [1, 3, 6, 12, 24, 48];
export const checkpointNote =
  "投稿ごとに全指標で同じ観測時刻を使います。各時点から 5 分以内（48 時間は 30 分以内）に最初に取得できた記録が対象です。";
export function clickRate(m: Sample["metrics"] | undefined) {
  return m?.impression_count && m.url_link_clicks !== undefined
    ? (100 * m.url_link_clicks) / m.impression_count
    : null;
}
export function date(at: number | null) {
  return at === null
    ? "—"
    : new Date(at).toLocaleString("ja-JP", {
        timeZone: "Asia/Tokyo",
        dateStyle: "short",
        timeStyle: "medium",
      });
}
export function History({
  post,
  samples,
}: {
  post: Publication;
  samples: Sample[];
}) {
  const [all, setAll] = useState(false);
  const published = post.published;
  const rows =
    all || !published
      ? samples.toReversed().map((row) => ({
          title:
            published === null
              ? "—"
              : Math.floor((row.at - published) / 60000).toLocaleString(
                  "ja-JP",
                ) + " 分",
          row,
        }))
      : checkpoints.map((hours) => ({
          title: hours + " 時間",
          row: checkpoint(published, samples, hours),
        }));
  return (
    <>
      <div className="line">
        <h3>公開後の累計</h3>
        {published !== null && (
          <button onClick={() => setAll(!all)} aria-pressed={all}>
            {all ? "定点に戻る" : "全観測を表示"}
          </button>
        )}
      </div>
      <p>
        時刻は日本時間です。未取得は「—」で表示します。
        {!all && published !== null && checkpointNote}
      </p>
      <div
        className="google-scroll"
        role="region"
        aria-label="投稿の観測履歴"
        tabIndex={0}
      >
        <table>
          <thead>
            <tr>
              {[
                "経過時間",
                "観測時刻",
                "表示",
                "URL クリック",
                "クリック率",
                "反応",
                "プロフィール",
                "いいね",
                "再投稿",
                "引用",
                "返信",
                "ブックマーク",
              ].map((label) => (
                <th key={label} scope="col">
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(({ title, row }) => {
              const m = row?.metrics;
              const rate = clickRate(m);
              const ctr = rate === null ? "—" : rate.toFixed(2) + "%";
              return (
                <tr key={row?.at ?? title}>
                  <th scope="row">{title}</th>
                  <td>
                    {date(row?.at ?? null)}
                    {row?.error && <div>{row.error}</div>}
                  </td>
                  {[
                    m?.impression_count,
                    m?.url_link_clicks,
                    ctr,
                    m?.engagements,
                    m?.user_profile_clicks,
                    m?.like_count,
                    m?.retweet_count,
                    m?.quote_count,
                    m?.reply_count,
                    m?.bookmark_count,
                  ].map((value, i) => (
                    <td key={i}>{value ?? "—"}</td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}
