import type { SqlDefinition } from "@business-console/contracts/bi";
import { counts } from "@business-console/contracts/social";

const examples = {
  bigquery: `SELECT
  DATE(datetimeMinute, 'Asia/Tokyo') AS label,
  SUM(requests) AS value
FROM cloudflare_reports.minute_html
WHERE datetimeMinute >= TIMESTAMP_SUB(
  CURRENT_TIMESTAMP(), INTERVAL 7 DAY
)
GROUP BY 1
ORDER BY 1`,
  d1: `SELECT
  external_key AS label,
  impression_count AS value
FROM posts
ORDER BY published DESC
LIMIT 20`,
};
export function SqlInput<T extends Pick<SqlDefinition, "sql" | "source">>({
  draft,
  change,
  execute,
  seriesExample,
}: {
  draft: T;
  seriesExample?: string;
  change: (d: T) => void;
  execute: () => void;
}) {
  const example = seriesExample ?? examples[draft.source];
  return (
    <>
      <div className="bi-sql-top">
        <label htmlFor="bi-sql">SQL</label>
        <button
          disabled={draft.sql === example}
          onClick={() => {
            if (
              !draft.sql.trim() ||
              confirm("入力した SQL を例で置き換えますか？")
            )
              change({ ...draft, sql: example });
          }}
        >
          例を挿入
        </button>
      </div>
      <textarea
        id="bi-sql"
        maxLength={12000}
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="off"
        spellCheck={false}
        placeholder="ここに SELECT 文を入力するか、「例を挿入」を押してください。"
        value={draft.sql}
        onChange={(e) => change({ ...draft, sql: e.target.value })}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            execute();
          }
        }}
      />
      {seriesExample ? (
        <p>
          読み取り専用 · 1 列目は区間の開始日時（例　2027-01-01 09:00）、2
          列目は数値。時差なしの日時は日本時間です。
        </p>
      ) : (
        <p>
          読み取り専用 · 1 列目はラベル、2 列目は数値（最大 720 行）。数値 1
          件だけでも表示できます。
        </p>
      )}
      <details className="bi-schema">
        <summary>使えるテーブルと列</summary>
        {draft.source === "d1" ? (
          <>
            <p>
              <code>posts</code>　公開済みの投稿と直近の取得成功時の実績（最大
              5,000 件）
            </p>
            <code>
              id, account, external_key, post_id, published, text, url, status
            </code>
            <p>
              <code>samples</code>　直近 30 日間の観測値（最大 30,000 件）。
              <code>posts.id = samples.id</code> で結合。日時はミリ秒単位の UNIX
              時刻です。
            </p>
            <code>id, at</code>
            <p>両方にある指標</p>
            <code>{Object.keys(counts.shape).join(", ")}</code>
          </>
        ) : (
          <>
            <p>
              <code>cloudflare_reports.minute_html</code>　HTML 配信の分別集計
            </p>
            <code>datetimeMinute, requests</code>
            <p>
              <code>analytics_reports.minute_events</code>　GA4
              の過去のイベント集計
            </p>
            <code>dateHourMinute, eventName, pagePath, eventCount</code>
            <p>
              接続先の GA4 データセットは <code>{"{{ga4}}"}</code>{" "}
              で指定できます。日次は <code>events_YYYYMMDD</code>、当日分は{" "}
              <code>events_intraday_YYYYMMDD</code> です。
            </p>
          </>
        )}
      </details>
    </>
  );
}
