import { useState } from "react";
import { readCsv } from "./csv.ts";
import {
  key,
  batch,
  type Publication,
} from "@business-console/contracts/publications";
export function Import({ existing }: { existing: Publication[] }) {
  const [preview, setPreview] = useState<ReturnType<typeof readCsv>>();
  const [selection, setSelection] = useState(new Set<string>());
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  async function load(files: File[]) {
    setBusy(true);
    setMessage("");
    setPreview(undefined);
    setSelection(new Set());
    try {
      const input = readCsv(
        await Promise.all(files.map((f) => f.text())),
        existing,
      );
      if (!input.posts.length && !input.games.size)
        setMessage("取り込める公開記録やプレイ開始回数がありません");
      setPreview(input);
    } catch {
      setMessage("公開記録と実績の CSV を確認してください");
    } finally {
      setBusy(false);
    }
  }
  async function submit(localOnly: boolean) {
    if (!preview) return;
    setBusy(true);
    try {
      if (localOnly) {
        sessionStorage.setItem(
          "preview",
          JSON.stringify(
            preview.posts
              .toSorted((a, b) => b.published.localeCompare(a.published))
              .map((p) => ({
                ...p,
                metrics: p.metrics.toSorted((a, b) => b.at.localeCompare(a.at)),
              })),
          ),
        );
      } else if (selection.size) {
        const data = batch.safeParse(
          preview.posts.filter((p) => selection.has(key(p))),
        );
        if (!data.success) {
          setMessage(
            "公開記録を 100 件以内、各記録の観測値を 250 件以内に絞ってください",
          );
          return;
        }
        const res = await fetch("/api/publications", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(data.data),
          redirect: "error",
        });
        if (res.status !== 204) throw Error();
      }
      if (preview.games.size)
        sessionStorage.setItem(
          "games",
          JSON.stringify(Array.from(preview.games, ([k, v]) => [k, [...v]])),
        );
      if (!localOnly) sessionStorage.removeItem("preview");
      location.assign("/");
    } catch {
      setMessage("取り込みに失敗しました。再度ログインしてお試しください");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section>
      <h1>CSV の取り込み</h1>
      <label className="file">
        公開記録と実績
        <input
          type="file"
          accept=".csv"
          multiple
          disabled={busy}
          onChange={(e) => void load(Array.from(e.target.files ?? []))}
        />
      </label>
      <p role="alert">{message}</p>
      {preview && (
        <>
          {preview.games.size > 0 && (
            <p>
              ゲーム {preview.games.size} 件の集計はこのタブだけに保存されます。
            </p>
          )}
          {preview.skipped > 0 && (
            <p>形式の合わない {preview.skipped} 行を除外しました。</p>
          )}
          {preview.posts.length > 0 && (
            <>
              <p>
                選んだ投稿の媒体、アカウント、投稿 ID、公開日時、公開 URL
                と累計の実績を保存します。エージェントも対象と実績を参照できます。
              </p>
              <label>
                <input
                  type="checkbox"
                  checked={selection.size === preview.posts.length}
                  onChange={(e) =>
                    setSelection(
                      new Set(e.target.checked ? preview.posts.map(key) : []),
                    )
                  }
                />
                すべて選択
              </label>
              {preview.posts.map((p) => (
                <label key={key(p)}>
                  <input
                    type="checkbox"
                    checked={selection.has(key(p))}
                    onChange={(e) => {
                      const next = new Set(selection);
                      if (e.target.checked) next.add(key(p));
                      else next.delete(key(p));
                      setSelection(next);
                    }}
                  />
                  <span>
                    {p.url.includes("&lc=") ? "YouTube コメント" : p.channel}　
                    {p.target}　{p.published.slice(0, 10)}
                    <small>{p.url}</small>
                  </span>
                </label>
              ))}
            </>
          )}
          <footer>
            {preview.posts.length > 0 && (
              <button disabled={busy} onClick={() => void submit(true)}>
                全件をこのタブで確認
              </button>
            )}
            <button
              className="primary"
              disabled={busy || (!selection.size && !preview.games.size)}
              onClick={() => void submit(false)}
            >
              取り込んで全体を見る
            </button>
          </footer>
        </>
      )}
    </section>
  );
}
