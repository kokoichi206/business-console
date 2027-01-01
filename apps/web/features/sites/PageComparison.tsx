import { useEffect, useState } from "react";
import { dateKey, jst, shifted } from "@business-console/contracts/time";
import {
  pageReports,
  type PageReport,
} from "@business-console/contracts/site-events";
import { GameEventTable, type EventOrder } from "./GameEventTable.tsx";
import { GameIntervals } from "./GameIntervals.tsx";
import { compareRows, type Periods } from "./compareRows.ts";
import { Choice } from "../../components/Choice.tsx";
import { RefreshButton } from "../../components/RefreshButton.tsx";
import { formatCount } from "../../formatCount.ts";

const labels = {
  games: "ゲーム",
  blog: "ブログ",
  shop: "ショップ",
  items: "商品別",
};
const actions = new Map([
  ["page_view", "ページ表示"],
  ["level_start", "プレイ開始"],
  ["level_end", "プレイ終了"],
  ["share", "共有"],
  ["scroll", "スクロール"],
  ["click", "外部クリック"],
  ["view_item_list", "商品表示"],
  ["select_item", "商品選択"],
]);
const label = (name: string) => actions.get(name) ?? name;
function Values({ pair }: { pair: Periods | undefined }) {
  return (
    <>
      {([2, 3] as const).map((i) => {
        const now = pair?.recent?.[i],
          before = pair?.previous?.[i];
        return (
          <span key={i}>
            <b>{now === undefined ? "—" : formatCount(now)}</b>
            <small>
              前週 {before === undefined ? "—" : formatCount(before)}
            </small>
          </span>
        );
      })}
    </>
  );
}
type Controls = {
  query: URLSearchParams;
  filter: (
    key: string,
    value: string,
    related?: Record<string, string | null>,
  ) => void;
};
function SiteBreakdown({
  report: { id, rows },
  query,
  filter,
}: Controls & { report: PageReport }) {
  const items = id === "items";
  const names = [...new Set(rows?.map((r) => r[1]))].sort();
  const key = id + "Event";
  const preferred = query.get(key) ?? "page_view";
  const event = names.includes(preferred) ? preferred : names[0];
  const groups = compareRows(rows ?? []);
  const list = event
    ? [...groups].sort(
        ([, a], [, b]) =>
          (b.get(event)?.recent?.[2] ?? -1) - (a.get(event)?.recent?.[2] ?? -1),
      )
    : [];
  return (
    <>
      {!items && event && (
        <label>
          比較するイベント
          <select value={event} onChange={(e) => filter(key, e.target.value)}>
            {names.map((n) => (
              <option key={n} value={n}>
                {label(n)}
              </option>
            ))}
          </select>
        </label>
      )}
      <p>
        {items
          ? "商品一覧での表示点数と選択点数を商品名ごとに集計します。"
          : "人数はそのイベントを起こした期間内のユーザー数です。行を開くと同じページのほかの行動を確認できます。"}
        「—」は該当する集計行がありません。
      </p>
      {event ? (
        <div className="path-list">
          <div className="path-row">
            <span>{items ? "商品名" : "ページ"}</span>
            <span>{items ? "一覧表示" : "回数"}</span>
            <span>{items ? "選択" : "人数"}</span>
          </div>
          {list.map(([path, events]) =>
            items ? (
              <div className="path-row" key={path}>
                <span>{path}</span>
                <Values pair={events.get(event)} />
              </div>
            ) : (
              <details key={path}>
                <summary className="path-row">
                  <span>{path}</span>
                  <Values pair={events.get(event)} />
                </summary>
                {[...events].sort().map(([name, pair]) => (
                  <div className="path-row" key={name}>
                    <span>{label(name)}</span>
                    <Values pair={pair} />
                  </div>
                ))}
              </details>
            ),
          )}
        </div>
      ) : (
        <p>期間内の記録はありません。</p>
      )}
    </>
  );
}

function eventOrder({ query, filter }: Controls): EventOrder {
  return {
    requested: query.get("gamesEvent"),
    ascending: query.get("gamesOrder") === "asc",
    select: (name, ascending) =>
      filter("gamesEvent", name, {
        gamesOrder: ascending ? "asc" : null,
      }),
  };
}

function Breakdown({
  report,
  query,
  filter,
}: Controls & { report: PageReport }) {
  const { id, rows, fetched, attempted } = report;
  return (
    <>
      {attempted?.getTime() !== fetched?.getTime() && (
        <p role="alert">
          更新に失敗しました。{rows && "前回の実績を表示しています。"}
        </p>
      )}
      {fetched === null ? (
        <p>未取得です。「更新」で直近 2 週を取得できます。</p>
      ) : (
        <>
          <p>
            {dateKey(shifted(fetched, -7, "day"))} 〜{" "}
            {dateKey(shifted(fetched, -1, "day"))}　前週{" "}
            {dateKey(shifted(fetched, -14, "day"))} 〜{" "}
            {dateKey(shifted(fetched, -8, "day"))}
            <br />
            {jst(fetched).format("YYYY-MM-DD HH:mm")} 取得（日本時間）
          </p>
          {id === "games" ? (
            <GameEventTable
              interval="week"
              end={jst(fetched).startOf("day").toDate()}
              rows={rows ?? []}
              {...eventOrder({ query, filter })}
            />
          ) : (
            <SiteBreakdown {...{ report, query, filter }} />
          )}
        </>
      )}
    </>
  );
}

async function readPages() {
  const res = await fetch("/api/pages", { redirect: "error" });
  if (!res.ok) throw Error();
  const json: unknown = await res.json();
  return pageReports.parse(json);
}
export function PageComparison({
  games,
  query,
  filter,
}: Controls & { games: boolean }) {
  const [reports, setReports] = useState<PageReport[]>();
  const [failed, setFailed] = useState(false),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    void readPages()
      .then(setReports)
      .catch(() => setFailed(true));
  }, []);
  async function sync() {
    setBusy(true);
    try {
      const res = await fetch("/api/pages/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
        redirect: "error",
      });
      setReports(await readPages());
      setFailed(!res.ok);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  const choices = reports?.filter((r) => (r.id === "games") === games);
  const report =
    choices?.find((r) => r.id === query.get("site")) ?? choices?.[0];
  if (!report && !failed) return null;
  const choice = query.get("gamesInterval");
  const interval =
    choice === "day" || choice === "60" || choice === "week" ? choice : "30";
  const onDemand = games && interval !== "week";
  const shortInterval = interval === "30" || interval === "60";
  const provisional = shortInterval && query.get("gamesProvisional") !== "off";
  return (
    <section className="insights">
      <div className="line">
        <h2>{games ? "ゲーム別の行動" : "ページと商品別の行動 · 週間比較"}</h2>
        {games && shortInterval && (
          <button
            type="button"
            role="switch"
            aria-checked={provisional}
            className="interval-switch"
            onClick={() =>
              filter("gamesProvisional", provisional ? "off" : "on")
            }
          >
            <span aria-hidden="true" />
            未確定値を含む
          </button>
        )}
        {games && (
          <Choice
            name="行動の比較期間"
            choices={[
              ["30", "30 分"],
              ["60", "1 時間"],
              ["day", "日別"],
              ["week", "週間"],
            ]}
            value={interval}
            onChange={(value) => filter("gamesInterval", value)}
          />
        )}
        {!onDemand && (
          <RefreshButton
            busy={busy}
            target="週間比較"
            onClick={() => void sync()}
          />
        )}
      </div>
      {failed && <p role="alert">週間比較の一部を取得できませんでした。</p>}
      {choices && report && (
        <>
          {!games && (
            <div className="comparison-tools">
              <Choice
                name="集計対象"
                choices={choices.map((r) => [r.id, labels[r.id]])}
                value={report.id}
                onChange={(v) => filter("site", v)}
              />
            </div>
          )}
          {onDemand ? (
            <GameIntervals
              key={interval + String(provisional)}
              provisional={provisional}
              minutes={interval === "day" ? "1440" : interval}
              order={eventOrder({ query, filter })}
            />
          ) : (
            <Breakdown key={report.id} {...{ report, query, filter }} />
          )}
        </>
      )}
    </section>
  );
}
