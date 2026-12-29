import { createRoot } from "react-dom/client";
import { useState, useEffect } from "react";
import { z } from "zod";
import { key, records, batch, type Publication } from "../../shared/model.ts";
import { readCsv, ranges, type Games } from "./csv.ts";
import "./style.css";
const query = new URLSearchParams(location.search);
const path = location.pathname;
const hours = Number(query.get("hours")) || 24;
const saved = z.array(
  z.tuple([z.string(), z.array(z.tuple([z.string(), z.number()]))]),
);
function savedGames(): Games {
  const raw = sessionStorage.getItem("games");
  return new Map(
    (raw ? saved.parse(JSON.parse(raw)) : []).map(([game, values]) => [
      game,
      new Map(values),
    ]),
  );
}
function filter(name: string, value: string) {
  query.set(name, value);
  location.search = query.toString();
}
const format = (value: number) => value.toLocaleString("ja-JP");
function GameTable({ games }: { games: Games }) {
  const entries = ranges(games, hours);
  const selected =
    entries.find((g) => g.name === query.get("game")) ?? entries[0];
  if (!selected) return null;
  const max = Math.max(...selected.values.map((v) => v[1]), 1);
  const min = Math.min(...selected.values.map((v) => v[1]));
  const times = selected.values.map(([t]) =>
    Date.parse(t.replace(" ", "T") + ":00+09:00"),
  );
  const start = Math.min(...times);
  const span = Math.max(...times) - start;
  const coords = selected.values.map(([t, n]) => ({
    x: span
      ? 4 +
        (592 * (Date.parse(t.replace(" ", "T") + ":00+09:00") - start)) / span
      : 300,
    y: 112 - (104 * (n - min)) / (max - min || 1),
  }));
  return (
    <section>
      <div className="line">
        <h2>ゲーム別のプレイ開始回数</h2>
        <select
          aria-label="集計期間"
          value={hours}
          onChange={(e) => filter("hours", e.target.value)}
        >
          {[1, 3, 6, 12, 24].map((n) => (
            <option key={n} value={n}>
              直近 {n} 時間
            </option>
          ))}
        </select>
      </div>
      <p>
        各日の最終観測からさかのぼった範囲で集計します。日付は日本時間です。
      </p>
      <figure>
        <figcaption>{selected.name} の当日累計</figcaption>
        <svg
          role="img"
          aria-label={selected.name + " の推移"}
          viewBox="0 0 600 120"
        >
          <polyline
            points={coords.map((p) => [p.x, p.y].join(",")).join(" ")}
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
          />
          {coords.map((p) => (
            <rect
              key={p.x}
              x={p.x - 2.5}
              y={p.y - 2.5}
              width="5"
              height="5"
              fill="currentColor"
            />
          ))}
        </svg>
        <div className="line">
          <span>{selected.first?.[0]}</span>
          <span>{selected.last?.[0].slice(11)}</span>
        </div>
      </figure>
      <div className="game header">
        <span>ゲーム</span>
        <span>観測範囲</span>
        <span>増加分</span>
        <span>当日累計</span>
      </div>
      {entries.map((g) => (
        <button
          key={g.name}
          className="game"
          aria-pressed={g === selected}
          onClick={() => filter("game", g.name)}
        >
          <span>{g.name}</span>
          <span>
            {g.first?.[0].slice(5)}
            {g.delta !== null ? "〜" + g.last?.[0].slice(11) : ""}
          </span>
          <b>{g.delta === null ? "—" : format(g.delta)}</b>
          <span>{g.last && format(g.last[1])}</span>
        </button>
      ))}
      <p>観測が 1 回のゲームは増加分を表示できません。</p>
    </section>
  );
}
function Posts({ posts, title }: { posts: Publication[]; title: string }) {
  const [limit, setLimit] = useState(6);
  if (!posts.length) return null;
  return (
    <section>
      <h2>{title}</h2>
      {posts.slice(0, limit).map((p) => {
        const latest = p.metrics.filter(
          (m, i, a) =>
            a.findIndex((x) => x.name === m.name && x.unit === m.unit) === i,
        );
        return (
          <a
            className="post"
            key={key(p)}
            href={p.url}
            target="_blank"
            rel="noreferrer"
          >
            <span>
              <strong>
                {p.url.includes("&lc=") ? "YouTube コメント" : p.channel}　
                {p.target}
              </strong>
              <small>
                {p.published.slice(0, 16).replace("T", " ")}　{p.id}
              </small>
            </span>
            <span className="metrics">
              {latest.map((m) => (
                <span title={m.at} key={m.name + m.unit}>
                  {m.name}{" "}
                  <b>
                    {format(m.value)} {m.unit}
                  </b>
                </span>
              ))}
            </span>
            <span aria-label="公開ページを開く">↗</span>
          </a>
        );
      })}
      {posts.length > limit && (
        <button onClick={() => setLimit(limit + 10)}>もっと見る</button>
      )}
    </section>
  );
}
function Import({ existing }: { existing: Publication[] }) {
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
  async function submit() {
    if (!preview) return;
    setBusy(true);
    try {
      if (selection.size) {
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
            <button
              className="primary"
              disabled={busy || (!selection.size && !preview.games.size)}
              onClick={() => void submit()}
            >
              取り込んで全体を見る
            </button>
          </footer>
        </>
      )}
    </section>
  );
}
function Dashboard() {
  const [theme, setTheme] = useState(document.documentElement.dataset.theme);
  const [posts, setPosts] = useState<Publication[]>();
  const [error, setError] = useState(false);
  const [games] = useState(savedGames);
  useEffect(() => {
    async function load() {
      const response = await fetch("/api/publications", { redirect: "error" });
      if (!response.ok) throw Error();
      const value: unknown = await response.json();
      setPosts(records.parse(value));
    }
    void load().catch(() => setError(true));
  }, []);
  const videos =
    posts?.filter((p) => p.channel === "YouTube" && !p.url.includes("&lc=")) ??
    [];
  const other =
    posts?.filter((p) => p.channel !== "YouTube" || p.url.includes("&lc=")) ??
    [];
  return (
    <>
      <a className="skip" href="#main">
        本文へ移動
      </a>
      <header>
        <div className="line">
          <a className="brand" href="/">
            事業ダッシュボード
          </a>
          <select
            aria-label="配色"
            value={theme}
            onChange={(e) => {
              const v = e.target.value;
              setTheme(v);
              document.documentElement.dataset.theme = v;
              localStorage.setItem("theme", v);
            }}
          >
            <option value="auto">端末に合わせる</option>
            <option value="light">ライト</option>
            <option value="dark">ダーク</option>
          </select>
        </div>
        <nav>
          {[
            ["/", "全体"],
            ["/posts", "SNS・記事"],
            ["/videos", "動画"],
            ["/games", "ゲーム"],
            ["/import", "取り込み"],
          ].map(([url, title]) => (
            <a
              key={url}
              aria-current={path === url ? "page" : undefined}
              href={url}
            >
              {title}
            </a>
          ))}
        </nav>
      </header>
      <main id="main">
        {error ? (
          <p role="alert">
            読み込めませんでした。<a href={path}>再読み込み</a>
          </p>
        ) : !posts ? (
          <div className="loading" aria-label="読み込み中" />
        ) : path === "/import" ? (
          <Import existing={posts} />
        ) : (
          <>
            {(path === "/" || path === "/games") && <GameTable games={games} />}
            {(path === "/" || path === "/posts") && (
              <Posts posts={other} title="SNS・記事" />
            )}
            {(path === "/" || path === "/videos") && (
              <Posts posts={videos} title="動画" />
            )}
            {!(path === "/"
              ? games.size || posts.length
              : path === "/games"
                ? games.size
                : path === "/videos"
                  ? videos.length
                  : other.length) && (
              <section className="empty">
                <h1>
                  {path === "/games" ? "ゲーム別のプレイ状況" : "公開後の実績"}
                </h1>
                <p>
                  {path === "/games"
                    ? "実績の CSV からプレイ開始回数を比較できます。"
                    : "公開記録と実績の CSV を選んでください。"}
                </p>
                <a className="primary" href="/import">
                  CSV を取り込む
                </a>
              </section>
            )}
          </>
        )}
      </main>
    </>
  );
}
const root = document.getElementById("root");
if (root) createRoot(root).render(<Dashboard />);
