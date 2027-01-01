import { jst } from "@business-console/contracts/time";
import { useEffect, useState } from "react";
import {
  realtimeStarts,
  type RealtimeStarts,
} from "@business-console/contracts/analytics";
import { RefreshButton } from "../../components/RefreshButton.tsx";
import { formatCount } from "../../formatCount.ts";
import "./liveStarts.css";

export function LiveStarts() {
  const [report, setReport] = useState<RealtimeStarts | null>();
  const [request, setRequest] = useState(0);
  const [busy, setBusy] = useState(true);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const refresh = () => setRequest((n) => n + 1);
    const visible = () => {
      if (!document.hidden) refresh();
    };
    async function load() {
      setBusy(true);
      try {
        const res = await fetch("/api/analytics/realtime", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: "{}",
          redirect: "error",
          signal: controller.signal,
        });
        if (!res.ok) throw Error();
        const raw: unknown = await res.json();
        const result = realtimeStarts.nullable().parse(raw);
        if (controller.signal.aborted) return;
        setReport(result);
        setFailed(false);
        if (result === null) return;
      } catch {
        if (controller.signal.aborted) return;
        setFailed(true);
      } finally {
        if (!controller.signal.aborted) setBusy(false);
      }
      timer = setTimeout(visible, 60000);
      document.addEventListener("visibilitychange", visible);
    }
    void load();
    return () => {
      controller.abort();
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [request]);
  if (report === null) return null;
  return (
    <StartPulse
      report={report}
      failed={failed}
      busy={busy}
      refresh={() => setRequest((n) => n + 1)}
    />
  );
}

export function StartPulse({
  report,
  failed,
  busy,
  refresh,
}: {
  report: RealtimeStarts | undefined;
  failed: boolean;
  busy: boolean;
  refresh: () => void;
}) {
  const [hover, setHover] = useState<number>();
  const counts = report?.counts;
  const peak = counts && Math.max(1, ...counts);
  const total = counts?.reduce((sum, n) => sum + n, 0);
  const clock = (index: number) =>
    report &&
    jst(report.fetched)
      .subtract(29 - index, "minute")
      .format("HH:mm");
  return (
    <section className="live-starts" aria-label="直近 30 分の開始速報">
      <div className="live-summary">
        <h2>
          開始速報 <span>直近 30 分</span>
        </h2>
        <strong>
          {total === undefined ? "—" : formatCount(total) + " 回"}
        </strong>
        <small>GA4 プロパティ全体</small>
      </div>
      {counts && peak && (
        <div className="live-history">
          <svg
            role="img"
            aria-label={
              "1 分ごとの開始回数。" +
              counts
                .map((n, i) => clock(i) + " に " + formatCount(n) + " 回")
                .join("、")
            }
            viewBox="0 0 300 50"
            preserveAspectRatio="none"
            onPointerLeave={() => setHover(undefined)}
          >
            {counts.map((n, i) => {
              const height = n === 0 ? 0 : Math.max(2, (n * 48) / peak);
              return (
                <g
                  key={i}
                  onPointerEnter={() => setHover(i)}
                  onPointerDown={() => setHover(i)}
                >
                  <rect
                    x={10 * i + 1}
                    y={50 - height}
                    width={8}
                    height={height}
                    rx="1"
                    fill="var(--action)"
                    opacity={i === hover ? 1 : i === 29 ? 0.45 : 0.8}
                  />
                  <rect
                    x={10 * i}
                    y={0}
                    width="10"
                    height="50"
                    fill="transparent"
                  />
                </g>
              );
            })}
          </svg>
          <div className="live-scale">
            <span>{clock(0)}</span>
            <span>
              {hover === undefined
                ? "1 分ごと"
                : clock(hover) + "　" + counts[hover] + " 回"}
            </span>
            <span>{clock(29)}</span>
          </div>
        </div>
      )}
      <div className="live-actions">
        <RefreshButton target="開始速報" busy={busy} onClick={refresh} />
        <small>
          {report
            ? jst(report.fetched).format("MM-DD HH:mm") + " 取得（日本時間）"
            : busy
              ? "取得中…"
              : ""}
        </small>
      </div>
      {failed && (
        <p role="status">
          開始速報を取得できませんでした。
          {report && "前回の速報を表示しています。"}
        </p>
      )}
    </section>
  );
}
