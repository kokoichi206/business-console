import { GameReport, type GameUpdate } from "./GameReport.tsx";
import { useEffect, useState } from "react";
import { snapshot, type Snapshot } from "@business-console/contracts/analytics";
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
                  result?.started?.getTime() === data?.started?.getTime(),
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
  async function update(...[action, body]: GameUpdate) {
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
  return (
    <GameReport
      data={data}
      query={query}
      filter={filter}
      failed={failed || rejected}
      busy={busy}
      update={update}
    />
  );
}
