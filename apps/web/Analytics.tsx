import { useEffect, useState } from "react";
import {
  compare,
  jst,
  snapshot,
  type Snapshot,
} from "../../shared/analytics.ts";
const format = (n: number) => n.toLocaleString("ja-JP");
export function Analytics({
  visible,
  query,
  filter,
}: {
  visible: boolean;
  query: URLSearchParams;
  filter: (key: string, value: string) => void;
}) {
  const [data, setData] = useState<Snapshot | null>();
  const [failed, setFailed] = useState(false);
  const [rejected, setRejected] = useState(false);
  const [retryRead, setRetryRead] = useState(false);
  const [busy, setBusy] = useState(false);
  async function read() {
    const response = await fetch("/api/analytics", { redirect: "error" });
    if (!response.ok) throw Error();
    const json: unknown = await response.json();
    return snapshot.nullable().parse(json);
  }
  useEffect(() => {
    void read()
      .then(setData)
      .catch(() => setFailed(true));
  }, []);
  useEffect(() => {
    if ((!data?.running && !retryRead) || busy) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    function poll() {
      timer = setTimeout(
        () =>
          void read()
            .then((result) => {
              if (!active) return;
              setData(result);
              setFailed(
                retryRead &&
                  !result?.running &&
                  result?.started === data?.started,
              );
              setRetryRead(false);
            })
            .catch(() => {
              if (active) {
                setFailed(true);
                poll();
              }
            }),
        5000,
      );
    }
    poll();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [data, retryRead, busy]);
  async function update(
    ...[action, body]:
      | ["sync", Record<string, never>]
      | ["launch", { path: string; launched: number | null }]
  ) {
    setBusy(true);
    setRejected(false);
    setRetryRead(false);
    setFailed(false);
    try {
      const response = await fetch("/api/analytics/" + action, {
        method: "POST",
        redirect: "error",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      setRejected(response.status !== 204);
      setData(await read());
    } catch {
      if (action === "sync") setRetryRead(true);
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  if (!visible) return null;
  if (data === null)
    return (
      <p role={failed || rejected ? "alert" : undefined}>
        {failed || rejected ? "更新に失敗しました。" : ""}
        Google アナリティクスは未接続です。<a href="/import">CSV を取り込む</a>
      </p>
    );
  if (!data)
    return failed ? (
      <p role="alert">
        ゲームの実績を読み込めませんでした。
        <a href={location.href}>再読み込み</a>
      </p>
    ) : (
      <div className="loading" aria-label="ゲームを読み込み中" />
    );
  const hours = [3, 6, 24].find((n) => String(n) === query.get("window")) ?? 24;
  const initial = query.get("period") === "launch";
  const list = compare(data, hours, initial);
  const selected = list.find((g) => g.path === query.get("path")) ?? list[0];
  const latest = data.days[0];
  const lastFetched = Math.max(...data.days.map((d) => d.fetched));
  return (
    <section className="analytics">
      <div className="line">
        <h2>ゲームの開始イベント</h2>
        <button
          disabled={busy || data.running}
          onClick={() => void update("sync", {})}
        >
          {busy || data.running ? "更新中…" : "最新の実績を取得"}
        </button>
      </div>
      {failed || rejected || data.error ? (
        <p role="alert">
          更新に失敗しました。
          {data.error === "Google HTTP 403"
            ? "Google アナリティクスの閲覧権限を確認してください。"
            : ""}
          {data.error?.match(/^\d{4}-/)
            ? "取得できなかった日 " + data.error
            : ""}
          {latest ? "取得済みの実績を表示しています。" : ""}
        </p>
      ) : null}
      {latest && (
        <p>
          最終取得 {jst(lastFetched).replace("T", " ")}（日本時間）　直近 3
          日は暫定値です。
        </p>
      )}
      {latest && !selected && <p>取得期間に開始イベントがありません。</p>}
      {selected && (
        <>
          <div className="line periods">
            <select
              aria-label="比較方法"
              value={initial ? "launch" : "recent"}
              onChange={(e) => filter("period", e.target.value)}
            >
              <option value="recent">直近の比較</option>
              <option value="launch">公開後の比較</option>
            </select>
            <select
              aria-label="比較時間"
              value={hours}
              onChange={(e) => filter("window", e.target.value)}
            >
              {[3, 6, 24].map((n) => (
                <option key={n} value={n}>
                  {n} 時間
                </option>
              ))}
            </select>
          </div>
          <p>
            再挑戦と各ステージの開始を含みます。
            {!initial &&
              "取得の 6 時間前までで前期間と比較できる最新の期間を優先します。"}
          </p>
          <div className="game header">
            <span>ページ</span>
            <span>対象期間</span>
            <span>開始回数</span>
            <span>{initial ? "公開後" : "前期間との差"}</span>
          </div>
          {list.map((g) => (
            <button
              className="game"
              aria-pressed={selected === g}
              key={g.path}
              onClick={() => filter("path", g.path)}
            >
              <span>{g.path}</span>
              {g.total === undefined ? (
                <span className="unavailable">{g.reason}</span>
              ) : (
                <>
                  <span>
                    {jst(g.start).slice(5).replace("T", " ")}〜
                    {jst(g.stop).slice(5).replace("T", " ")}
                  </span>
                  <b>{format(g.total)}</b>
                  <span>
                    {initial
                      ? hours + " 時間"
                      : g.previous == null
                        ? "—"
                        : (g.total > g.previous ? "+" : "") +
                          format(g.total - g.previous)}
                  </span>
                </>
              )}
            </button>
          ))}
          <section key={selected.path}>
            <h2>{selected.path}</h2>
            {selected.total !== undefined && (
              <>
                <figure>
                  <figcaption>1 時間ごとの開始回数</figcaption>
                  <svg
                    viewBox="0 0 600 112"
                    role="img"
                    aria-label="開始回数の推移"
                  >
                    {(() => {
                      const max = Math.max(...selected.bins, 1);
                      const coords = selected.bins.map((n, i) => ({
                        x: 6 + (i * 588) / (hours - 1),
                        y: 105 - (n * 98) / max,
                        n,
                      }));
                      return (
                        <>
                          <polyline
                            points={coords
                              .map(({ x, y }) => x + "," + y)
                              .join(" ")}
                            stroke="currentColor"
                            fill="none"
                            strokeWidth="1.5"
                          />
                          {coords.map(({ x, y, n }, i) => (
                            <rect
                              key={x}
                              x={x - 3}
                              y={y - 3}
                              width="6"
                              height="6"
                              fill="currentColor"
                            >
                              <title>
                                {jst(selected.start + i * 3600000).slice(11)}　
                                {format(n)} 回
                              </title>
                            </rect>
                          ))}
                        </>
                      );
                    })()}
                  </svg>
                  <div className="line">
                    <span>{jst(selected.start).slice(11)}</span>
                    <span>{jst(selected.stop - 3600000).slice(11)}</span>
                  </div>
                </figure>
                {selected.sources.length > 0 && (
                  <>
                    <h3>流入経路別の開始回数</h3>
                    {selected.sources.map(([source, count]) => (
                      <div className="line" key={source}>
                        <span>{source}</span>
                        <b>{format(count)} 回</b>
                      </div>
                    ))}
                  </>
                )}
              </>
            )}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const value = new FormData(e.currentTarget).get("launched");
                void update("launch", {
                  path: selected.path,
                  launched:
                    typeof value === "string" && value
                      ? Date.parse(value + ":00+09:00")
                      : null,
                });
              }}
            >
              <label>
                公開日時（日本時間）
                <input
                  type="datetime-local"
                  name="launched"
                  max={jst(Date.now())}
                  defaultValue={selected.launched ? jst(selected.launched) : ""}
                />
              </label>
              <button disabled={busy || data.running}>公開日時を保存</button>
            </form>
          </section>
        </>
      )}
    </section>
  );
}
