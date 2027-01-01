import { SortHeader } from "../../components/SortHeader.tsx";
import { jst } from "@business-console/contracts/time";
import type { SiteReport } from "@business-console/contracts/site-events";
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
export function SiteTable({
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
    const start = jst(snapshot.fetched)
      .subtract(days - 1, "day")
      .format("YYYY-MM-DD");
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
            {jst(snapshot.fetched)
              .subtract(days - 1, "day")
              .format("MM-DD")}
            〜{jst(snapshot.fetched).format("MM-DD HH:mm")}（日本時間）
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
