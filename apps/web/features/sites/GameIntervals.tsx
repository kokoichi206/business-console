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
  order,
}: {
  minutes: GameInterval;
  order: EventOrder;
}) {
  const [report, setReport] = useState<GameIntervalReport | null>();
  const [busy, setBusy] = useState(true);
  const [failed, setFailed] = useState(false);
  const duration = Number(minutes) * 60000;

  async function load(end?: number) {
    setBusy(true);
    setFailed(false);
    try {
      const response = await fetch("/api/pages/games", {
        method: "POST",
        redirect: "error",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ minutes, end }),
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
  }, [minutes]);

  return (
    <>
      <div className="line interval-nav">
        {report && (
          <div>
            <strong>{range(report.end - duration, report.end)}</strong>
            <small>
              {minutes === "1440" ? "前日" : "前区間"}{" "}
              {range(report.end - 2 * duration, report.end - duration)}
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
                disabled={busy || report.end + duration > report.latest}
                onClick={() => void load(report.end + duration)}
              >
                次へ
              </button>
            </>
          )}
          {report && report.end + duration <= report.latest ? (
            <button disabled={busy} onClick={() => void load()}>
              最新へ
            </button>
          ) : (
            <RefreshButton
              busy={busy}
              target="時間比較"
              onClick={() => void load()}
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
          <p className="interval-latest">
            {minutes === "1440" ? "取得時刻" : "GA4 の最新イベント"}{" "}
            {time(report.latest)}（日本時間） · 暫定値
          </p>
          <GameEventTable
            end={report.end}
            rows={report.rows}
            interval={minutes}
            {...order}
          />
        </>
      )}
    </>
  );
}
