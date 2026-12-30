import { compare } from "./features/games/compare.ts";
import { useEffect, useState } from "react";
import {
  jst,
  snapshot,
  type Snapshot,
} from "@business-console/contracts/analytics";
import { GameComparison } from "./GameComparison.tsx";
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
        <h2>ゲーム別の開始回数</h2>
        <button
          aria-label={busy || data.running ? "更新中…" : "最新の実績を取得"}
          disabled={busy || data.running}
          onClick={() => void update("sync", {})}
        >
          {busy || data.running ? "更新中…" : "更新"}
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
          {jst(lastFetched).slice(5).replace("T", " ")} 取得　再挑戦を含む暫定値
        </p>
      )}
      {latest && !selected && <p>取得期間に開始イベントがありません。</p>}
      {selected && (
        <GameComparison {...{ list, selected, initial, hours, query, filter }}>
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
        </GameComparison>
      )}
    </section>
  );
}
