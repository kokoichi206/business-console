import { SortHeader } from "../../components/SortHeader.tsx";
import { useEffect, useState } from "react";
import { day, dateKey, jst } from "@business-console/contracts/analytics";
import {
  siteReports,
  type SiteReport,
} from "@business-console/contracts/site-events";
import { Choice } from "../../components/Choice.tsx";
const names = new Map([
  ["page_view", "ページ表示"],
  ["first_visit", "初回訪問"],
  ["session_start", "セッション開始"],
  ["scroll", "スクロール"],
  ["click", "外部リンクのクリック"],
  ["user_engagement", "エンゲージメント"],
  ["view_item_list", "商品表示"],
  ["select_item", "商品選択"],
]);
function Site({
  report,
  days,
  sort,
  change,
}: {
  report: SiteReport;
  days: number;
  sort: string | null;
  change: (v: string) => void;
}) {
  const byName = sort === "event" || sort === "-event";
  const asc = sort === "event" || sort === "count";
  const label = (event: string) => names.get(event) ?? event;

  const { id, snapshot, failed } = report;
  const counts = new Map<string, number>();
  if (snapshot) {
    const start = dateKey(snapshot.fetched - (days - 1) * day);
    for (const [date, event, n] of snapshot.rows) {
      if (date >= start) counts.set(event, (counts.get(event) ?? 0) + n);
    }
  }
  return (
    <section>
      <h3>{id === "blog" ? "はてなブログ" : "ひとり素材店"}</h3>
      {failed && (
        <p role="alert">
          更新に失敗しました。{snapshot ? "前回の実績を表示しています。" : ""}
        </p>
      )}
      {!snapshot && !failed && <p>未取得です。</p>}
      {snapshot && (
        <>
          <small>
            {dateKey(snapshot.fetched - (days - 1) * day).slice(5)}〜
            {jst(snapshot.fetched).slice(5).replace("T", " ")}（日本時間）
          </small>
          {counts.size ? (
            <table aria-label={id === "blog" ? "はてなブログ" : "ひとり素材店"}>
              <thead>
                <tr>
                  <SortHeader
                    active={byName}
                    asc={asc}
                    label="イベント"
                    onClick={() => change(byName && asc ? "-event" : "event")}
                  />
                  <SortHeader
                    active={!byName}
                    asc={asc}
                    label="回数"
                    onClick={() => change(!byName && !asc ? "count" : "-count")}
                  />
                </tr>
              </thead>
              <tbody>
                {[...counts]
                  .sort(
                    ([a, x], [b, y]) =>
                      (asc ? 1 : -1) *
                        (byName
                          ? label(a).localeCompare(label(b), "ja")
                          : x - y) || a.localeCompare(b),
                  )
                  .map(([event, n]) => (
                    <tr key={event}>
                      <th scope="row" title={event}>
                        {label(event)}
                      </th>
                      <td>{n.toLocaleString("ja-JP")}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          ) : (
            <p>この期間のイベントはまだ記録されていません。</p>
          )}
        </>
      )}
    </section>
  );
}
async function read() {
  const response = await fetch("/api/sites", { redirect: "error" });
  if (!response.ok) throw Error();
  const json: unknown = await response.json();
  return siteReports.parse(json);
}
export function SiteEvents({
  query,
  filter,
}: {
  query: URLSearchParams;
  filter: (k: string, v: string) => void;
}) {
  const [reports, setReports] = useState<SiteReport[]>();
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void read()
      .then(setReports)
      .catch(() => setFailed(true));
  }, []);
  async function update() {
    setBusy(true);
    try {
      const res = await fetch("/api/sites/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
        redirect: "error",
      });
      const latest = await read();
      setReports(latest);
      setFailed(!res.ok && !latest.some((r) => r.failed));
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  const days = [1, 7, 28].find((n) => String(n) === query.get("days")) ?? 28;
  if (!failed && !reports)
    return <div className="loading" aria-label="サイトを読み込み中" />;
  if (reports?.length === 0) return null;
  return (
    <section className="sites">
      <div className="line">
        <h2>サイトのイベント</h2>
        <button
          disabled={busy}
          aria-label="サイトの実績を取得"
          onClick={() => void update()}
        >
          {busy ? "更新中…" : "更新"}
        </button>
      </div>
      {failed && <p role="alert">サイトの実績を取得できませんでした。</p>}
      <Choice
        name="集計日数"
        choices={[
          ["1", "今日"],
          ["7", "7 日"],
          ["28", "28 日"],
        ]}
        value={String(days)}
        onChange={(v) => filter("days", v)}
      />
      <div className="site-pair">
        {reports?.map((report) => (
          <Site
            key={report.id}
            report={report}
            days={days}
            sort={query.get(report.id + "Sort")}
            change={(v) => filter(report.id + "Sort", v)}
          />
        ))}
      </div>
    </section>
  );
}
