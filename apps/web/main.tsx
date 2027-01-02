import { Social } from "./features/social/Social.tsx";
import { SocialBoard } from "./features/social/SocialBoard.tsx";
import { BI } from "./BI.tsx";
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
  const preview =
    path === "/bi" && query.get("view") !== "imports"
      ? null
      : path === "/import" || path === "/connections"
        ? null
        : temporary;
  const showBI = path === "/bi" && query.get("view") !== "imports";
  const audience =
    !preview && path === "/games" && query.get("gamesView") === "audience";
  const posts = preview ?? stored;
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
          <a className="brand" href="/" onClick={follow}>
            <img src="/icon.svg" alt="" width="28" height="28" />
            事業ダッシュボード
          </a>
          <Appearance />
        </div>
        <nav>
          {[
            ["/bi", "BI"],

            ["/posts", "SNS・記事"],
            ["/videos", "動画"],
            ["/games", "ゲーム"],
            ["/sites", "サイト"],
            ["/connections", "連携"],
            ["/import", "取り込み"],
          ].map(([url, title]) => (
            <a
              key={url}
              aria-current={path === url ? "page" : undefined}
              href={url}
              onClick={follow}
            >
              {title}
            </a>
          ))}
        </nav>
      </header>
      <main id="main">
        {showBI ? (
          <>
            <div className="bi">
              <Choice
                name="BI の表示"
                choices={[
                  ["board", "分析ボード"],
                  ["social", "X 投稿"],
                ]}
                value={query.get("view") === "social" ? "social" : "board"}
                onChange={(v) => filter("view", v)}
              />
            </div>
            {query.get("view") === "social" ? <SocialBoard /> : <BI />}

            <a className="primary" href="/bi?view=imports" onClick={follow}>
              取り込み実績を見る
            </a>
          </>
        ) : (
          <>
            {path === "/bi" && (
              <a className="primary" href="/bi" onClick={follow}>
                分析ボードに戻る
              </a>
            )}
            {preview && (
              <div className="line preview">
                このタブで CSV を確認中
                <button
                  onClick={() => {
                    sessionStorage.removeItem("preview");
                    sessionStorage.removeItem("games");
                    location.assign("/");
                  }}
                >
                  確認を終了
                </button>
              </div>
            )}
            {!preview && path === "/games" && (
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
            {!preview &&
              !audience &&
              (path === "/sites" || path === "/games") && (
                <PageComparison
                  games={path === "/games"}
                  query={query}
                  filter={filter}
                />
              )}
            {!preview && path === "/videos" && (
              <Videos {...{ query, filter }} />
            )}
            <Analytics
              visible={!preview && !audience && path === "/games"}
              query={query}
              filter={filter}
            />
            {!preview && path === "/posts" && <Social settings={false} />}
            {!preview && path === "/sites" && (
              <SiteEvents query={query} filter={filter} />
            )}
            {path === "/connections" ? (
              <>
                <Social settings />
                <Connections query={query} />
              </>
            ) : error && !preview ? (
              <p role="alert">
                読み込めませんでした。<a href={path}>再読み込み</a>
              </p>
            ) : !posts ? (
              <div className="loading" aria-label="読み込み中" />
            ) : path === "/import" ? (
              <Import existing={posts} />
            ) : (
              <>
                {!audience && (path === "/bi" || path === "/games") && (
                  <ImportedGames games={games} query={query} filter={filter} />
                )}
                {(path === "/bi" || path === "/posts") && (
                  <Posts posts={other} title="SNS・記事" />
                )}
                {(path === "/bi" || path === "/videos") && (
                  <Posts
                    posts={videos}
                    title={path === "/videos" ? "動画の取り込み記録" : "動画"}
                  />
                )}
                {((path === "/videos" && preview && !videos.length) ||
                  (path === "/posts" && !other.length) ||
                  (path === "/games" && preview && !games.size)) && (
                  <section className="empty">
                    <h1>
                      {path === "/games"
                        ? "ゲーム別のプレイ状況"
                        : "公開後の実績"}
                    </h1>
                    <p>
                      {path === "/games"
                        ? "実績の CSV からプレイ開始回数を比較できます。"
                        : "公開記録と実績の CSV を選んでください。"}
                    </p>
                    <a className="primary" href="/import" onClick={follow}>
                      CSV を取り込む
                    </a>
                  </section>
                )}
              </>
            )}
          </>
        )}
      </main>
    </>
  );
}
const root = document.getElementById("root");
if (root) createRoot(root).render(<Dashboard />);
