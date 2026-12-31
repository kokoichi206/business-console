import { useEffect, useState } from "react";
import { jst, dateKey, day } from "@business-console/contracts/analytics";
import {
  gameIntervalReport,
  type GameInterval,
  type GameIntervalReport,
} from "@business-console/contracts/site-events";
import { RefreshButton } from "../../components/RefreshButton.tsx";
import { GameEventTable, type EventOrder } from "./GameEventTable.tsx";

function time(at: number) {
  return jst(at).slice(5).replace("-", "/").replace("T", " ");
}

function range(start: number, end: number) {
  if (end - start === day) return dateKey(start);
  return (
    time(start) +
    "〜" +
    (time(end).endsWith("00:00") ? "24:00" : time(end).slice(6))
  );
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
  const duration = Number(minutes) * 60000;

  const span = report?.observedMinutes
    ? report.observedMinutes * 60000
    : duration;
  const latestEnd = report?.latestEnd ?? report?.latest;
  const history =
    report && latestEnd != null && report.end + duration <= latestEnd;
  const openCurrent = report?.canOpenCurrent && report.end === report.latestEnd;
  const live = report?.live;
  const width = span / 60000;
  async function load(end?: number, current = false) {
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
            <strong>
              {range(report.end - duration, report.end - duration + span)}
            </strong>
            <small>
              {minutes === "1440" ? "前日" : "前区間"}{" "}
              {range(
                report.end - 2 * duration,
                report.end - 2 * duration + span,
              )}
            </small>
          </div>
        )}
        <div className="interval-actions">
          {report && (
            <>
              <button
                disabled={busy}
                onClick={() => void load(report.end - duration)}
              >
                前へ
              </button>
              <button
                disabled={busy || (!history && !openCurrent)}
                onClick={() =>
                  openCurrent
                    ? void load(undefined, true)
                    : void load(report.end + duration)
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
