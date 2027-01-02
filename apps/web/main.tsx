import { Social } from "./features/social/Social.tsx";
import { SocialBoard } from "./features/social/SocialBoard.tsx";
import { BI } from "./BI.tsx";
import { readFilter } from "./features/bi/Library.tsx";
import { Videos } from "./features/google/Videos.tsx";
import { PageComparison } from "./features/sites/PageComparison.tsx";
import { createRoot } from "react-dom/client";
import { useEffect, useState } from "react";
import {
  records,
  type Publication,
} from "@business-console/contracts/publications";
import "./style.css";
import { usePage } from "./usePage.ts";
import { Appearance } from "./components/Appearance.tsx";
import { Audience } from "./features/games/Audience.tsx";
import { Choice } from "./components/Choice.tsx";
import { LiveStarts } from "./features/games/LiveStarts.tsx";
import { Analytics } from "./features/games/Analytics.tsx";
import { SiteEvents } from "./features/sites/SiteEvents.tsx";
import { Import } from "./features/import/Import.tsx";
import { ImportedGames, savedGames } from "./features/import/ImportedGames.tsx";
import { Connections } from "./features/google/Connections.tsx";
import { Posts } from "./features/publications/Posts.tsx";

function Dashboard() {
  const { path: route, query, filter, follow } = usePage();
  const path = route === "/overview" || route === "/" ? "/bi" : route;
  const [stored, setPosts] = useState<Publication[]>();
  const [error, setError] = useState(false);
  const [games] = useState(savedGames);
  const [temporary] = useState(() => {
    const raw = sessionStorage.getItem("preview");
    return raw ? records.parse(JSON.parse(raw)) : null;
  });
  const [selection, select] = useState(readFilter);
  const view = path === "/bi" ? query.get("view") : null;
  const daily = view === "youtube" || view === "adsense";
  const imports = view === "imports";
  const settings = path === "/import" || path === "/connections";
  const active = settings
    ? "/connections"
    : path === "/posts"
      ? "/posts"
      : "/bi";
  const preview = imports ? temporary : null;
  const posts = preview ?? stored;
  const audience = path === "/games" && query.get("gamesView") === "audience";
  const needsRecords = (!preview && imports) || path === "/import";
  useEffect(() => {
    if (!needsRecords || stored) return;
    async function load() {
      const response = await fetch("/api/publications", { redirect: "error" });
      if (!response.ok) throw Error();
      const value: unknown = await response.json();
      setPosts(records.parse(value));
    }
    void load().catch(() => setError(true));
  }, [needsRecords, stored]);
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
          <a className="brand" href="/" onClick={follow}>
            <img src="/icon.svg" alt="" width="28" height="28" />
            事業ダッシュボード
          </a>
          <Appearance />
        </div>
        <nav>
          {[
            ["/bi", "BI"],
            ["/posts", "投稿管理"],
            ["/connections", "設定"],
          ].map(([url, title]) => (
            <a
              key={url}
              aria-current={active === url ? "page" : undefined}
              href={url}
              onClick={follow}
            >
              {title}
            </a>
          ))}
        </nav>
      </header>
      <main id="main">
        {settings && (
          <div className="section-links">
            <a
              href="/connections"
              aria-current={path === "/connections" ? "page" : undefined}
              onClick={follow}
            >
              連携
            </a>
            <a
              href="/import"
              aria-current={path === "/import" ? "page" : undefined}
              onClick={follow}
            >
              CSV 取り込み
            </a>
          </div>
        )}
        {active === "/bi" &&
          (path !== "/bi" || imports || daily || view === "social") && (
            <div className="section-links">
              <a href="/bi" onClick={follow}>
                ← 分析ボードに戻る
              </a>
            </div>
          )}
        {daily && <Connections query={query} report={view} />}
        {path === "/bi" &&
          !imports &&
          !daily &&
          (view === "social" ? (
            <SocialBoard />
          ) : (
            <BI selection={selection} select={select} follow={follow} />
          ))}
        {path === "/posts" && <Social settings={false} />}
        {path === "/connections" && (
          <>
            <Social settings />
            <Connections query={query} />
          </>
        )}
        {path === "/videos" && <Videos query={query} filter={filter} />}
        {path === "/games" && (
          <>
            <Choice
              name="ゲームの表示"
              choices={[
                ["activity", "行動"],
                ["audience", "DAU・再訪"],
              ]}
              value={audience ? "audience" : "activity"}
              onChange={(v) => filter("gamesView", v)}
            />
            {audience ? <Audience /> : <LiveStarts />}
          </>
        )}
        {!audience && (path === "/sites" || path === "/games") && (
          <PageComparison
            games={path === "/games"}
            query={query}
            filter={filter}
          />
        )}
        {path === "/games" && (
          <Analytics visible={!audience} query={query} filter={filter} />
        )}
        {path === "/sites" && <SiteEvents query={query} filter={filter} />}
        {(imports || path === "/import") &&
          (error && !preview ? (
            <p role="alert">
              読み込めませんでした。<a href={location.href}>再読み込み</a>
            </p>
          ) : !posts ? (
            <div className="loading" aria-label="読み込み中" />
          ) : !imports ? (
            <Import existing={posts} />
          ) : (
            <>
              <h1>取り込み実績</h1>
              {preview && (
                <div className="line preview">
                  このタブで CSV を確認中
                  <button
                    onClick={() => {
                      sessionStorage.removeItem("preview");
                      sessionStorage.removeItem("games");
                      location.assign("/bi");
                    }}
                  >
                    確認を終了
                  </button>
                </div>
              )}
              <ImportedGames games={games} query={query} filter={filter} />
              <Posts posts={other} title="SNS・記事" />
              <Posts posts={videos} title="動画" />
              {!posts.length && !games.size && (
                <p>取り込み実績はありません。</p>
              )}
              <a className="primary" href="/import" onClick={follow}>
                CSV を取り込む
              </a>
            </>
          ))}
      </main>
    </>
  );
}
const root = document.getElementById("root");
if (root) createRoot(root).render(<Dashboard />);
