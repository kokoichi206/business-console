import { useEffect, useState } from "react";
import { dateKey, jst, shifted } from "@business-console/contracts/time";
import { day } from "@business-console/contracts/analytics";
import {
  gameIntervalReport,
  type GameInterval,
  type GameIntervalReport,
} from "@business-console/contracts/site-events";
import { RefreshButton } from "../../components/RefreshButton.tsx";
import { GameEventTable, type EventOrder } from "./GameEventTable.tsx";

function time(at: Date) {
  return jst(at).format("MM/DD HH:mm");
}

function range(start: Date, end: Date) {
  if (end.getTime() - start.getTime() === day) return dateKey(start);
  const until = jst(end).format("HH:mm");
  return time(start) + "〜" + (until === "00:00" ? "24:00" : until);
}

export function GameIntervals({
  minutes,
  provisional,
  order,
}: {
  minutes: GameInterval;
  provisional: boolean;
  order: EventOrder;
}) {
  const [report, setReport] = useState<GameIntervalReport | null>();
  const [busy, setBusy] = useState(true);
  const [failed, setFailed] = useState(false);
  const adjacent = (end: Date, steps: number) =>
    shifted(end, steps * Number(minutes), "minute");

  const latestEnd = report?.latestEnd ?? report?.latest;
  const history =
    report && latestEnd != null && adjacent(report.end, 1) <= latestEnd;
  const openCurrent =
    report?.canOpenCurrent &&
    report.end.getTime() === report.latestEnd?.getTime();
  const live = report?.live;
  const width = report?.observedMinutes ?? Number(minutes);
  const period = (start: Date) => range(start, shifted(start, width, "minute"));
  async function load(end?: Date, current = false) {
    setBusy(true);
    setFailed(false);
    try {
      const response = await fetch("/api/pages/games", {
        method: "POST",
        redirect: "error",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ minutes, end, provisional, current }),
      });
      if (!response.ok) throw Error();
      const json: unknown = await response.json();
      setReport(gameIntervalReport.nullable().parse(json));
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    void load();
  }, [minutes, provisional]);

  return (
    <>
      <div className="line interval-nav">
        {report && (
          <div>
            <strong>{period(adjacent(report.end, -1))}</strong>
            <small>
              {minutes === "1440" ? "前日" : "前区間"}{" "}
              {period(adjacent(report.end, -2))}
            </small>
          </div>
        )}
        <div className="interval-actions">
          {report && (
            <>
              <button
                disabled={busy}
                onClick={() => void load(adjacent(report.end, -1))}
              >
                前へ
              </button>
              <button
                disabled={busy || (!history && !openCurrent)}
                onClick={() =>
                  openCurrent
                    ? void load(undefined, true)
                    : void load(adjacent(report.end, 1))
                }
              >
                次へ
              </button>
            </>
          )}
          {history ? (
            <button disabled={busy} onClick={() => void load()}>
              最新へ
            </button>
          ) : (
            <RefreshButton
              busy={busy}
              target="時間比較"
              onClick={() => void load(undefined, !!report?.observedMinutes)}
            />
          )}
        </div>
      </div>
      {failed && (
        <p role="alert">
          時間比較を取得できませんでした。
          {report && "前回の取得結果を表示しています。"}
        </p>
      )}
      {report === null && (
        <p>昨日から今日までのイベントがまだ報告されていません。</p>
      )}
      {report && (
        <>
          <div className="interval-latest">
            {live && (
              <p className="interval-live" role="status">
                <b>速報</b>
                {report.observedMinutes
                  ? "途中経過 · 各区間の最初の " +
                    report.observedMinutes +
                    " 分を比較。"
                  : ""}
                ページ表示と 1
                分間の最大アクティブ人数を表示。開始・終了は反映待ちです。
                {live.recent.covered < width && (
                  <strong>
                    {" "}
                    対象区間は {width} 分中 {live.recent.covered} 分を取得。
                  </strong>
                )}
                {live.previous && live.previous.covered < width && (
                  <strong>
                    {" "}
                    前区間は {width} 分中 {live.previous.covered} 分を取得。
                  </strong>
                )}
                {!live.previous && " 前区間は通常集計です。"}
                {(live.recent.omitted || live.previous?.omitted) &&
                  " パスを特定できないタイトルは除外しています。"}
              </p>
            )}
            {report.latest === null ? (
              "通常集計は未反映です。"
            ) : (
              <>
                {minutes === "1440" ? "取得時刻" : "GA4 通常集計の最新イベント"}{" "}
                {time(report.latest)}（日本時間）
                {!live && " · 集計後に変わる場合があります"}
              </>
            )}
          </div>
          <GameEventTable
            end={report.end}
            observedMinutes={report.observedMinutes}
            rows={report.rows}
            live={live}
            interval={minutes}
            {...order}
          />
        </>
      )}
    </>
  );
}
