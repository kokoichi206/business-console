import { useEffect, useState } from "react";
import type { Publication } from "@business-console/contracts/social";
import { socialAccounts, socialPosts, socialReport } from "./socialApi.ts";
import { date } from "./History.tsx";
import { PostTrends } from "./PostTrends.tsx";

type Accounts = Awaited<ReturnType<typeof socialAccounts>>;
type Report = Awaited<ReturnType<typeof socialReport>>;
const limit = 4;

function Comparisons({ account }: { account: string }) {
  const [posts, setPosts] = useState<Publication[]>([]);
  const [selected, select] = useState<string[]>([]);
  const [offset, setOffset] = useState(0);
  const [page, setPage] = useState<"loading" | "more" | "end" | "error">(
    "loading",
  );
  const [reportFailed, failReport] = useState(false);
  const [reports, setReports] = useState<Report[]>();
  useEffect(() => {
    if (page !== "loading") return;
    let active = true;
    void socialPosts(account, offset)
      .then((rows) => {
        if (!active) return;
        const published = rows.filter(
          (p) => p.published !== null && p.status === "published",
        );
        setPosts((prev) => [
          ...prev,
          ...published.filter(
            (p) => !prev.some((q) => q.external_key === p.external_key),
          ),
        ]);
        if (!posts.length)
          select(published.slice(0, 3).map((p) => p.external_key));
        setOffset(offset + rows.length);
        setPage(rows.length === 50 ? "more" : "end");
      })
      .catch(() => {
        if (active) setPage("error");
      });
    return () => {
      active = false;
    };
  }, [account, offset, page, posts.length]);
  useEffect(() => {
    let active = true;
    void Promise.all(selected.map((key) => socialReport(account, key)))
      .then((rows) => {
        if (active) setReports(rows);
      })
      .catch(() => {
        if (active) failReport(true);
      });
    return () => {
      active = false;
    };
  }, [account, selected]);
  if (reportFailed)
    return (
      <p role="alert">投稿の読み込みに失敗しました。再読み込みしてください。</p>
    );
  return (
    <>
      {posts.length > 0 && (
        <details className="post-picker">
          <summary>
            比較する投稿を選ぶ（{selected.length} / {limit}）
          </summary>
          {posts.map((p) => {
            const id = p.external_key,
              checked = selected.includes(id);
            return (
              <label key={id}>
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={!checked && selected.length >= limit}
                  onChange={() => {
                    setReports(undefined);
                    select(
                      checked
                        ? selected.filter((k) => k !== id)
                        : [...selected, id],
                    );
                  }}
                />
                <span>
                  <small>
                    {date(p.published)} · {id}
                  </small>
                  {p.text}
                </span>
              </label>
            );
          })}
        </details>
      )}
      {page === "error" && (
        <p role="alert">
          投稿一覧を読み込めませんでした。
          <button onClick={() => setPage("loading")}>再試行</button>
        </p>
      )}
      {page === "loading" && <p role="status">投稿を読み込み中…</p>}
      {page === "more" && (
        <>
          {!posts.length && <p>ここまでの一覧に公開済みの投稿はありません。</p>}
          <button onClick={() => setPage("loading")}>
            次の 50 件も読み込む
          </button>
        </>
      )}
      {!posts.length ? (
        page === "end" && (
          <p>
            公開済みの投稿がありません。<a href="/posts">投稿を管理</a>
          </p>
        )
      ) : !selected.length ? (
        <p>比較する投稿を選んでください。</p>
      ) : (
        <PostTrends reports={reports} />
      )}
    </>
  );
}
export function SocialBoard() {
  const [accounts, setAccounts] = useState<Accounts>();
  const [account, setAccount] = useState("");
  const [failed, fail] = useState(false);
  useEffect(() => {
    void socialAccounts()
      .then((rows) => {
        setAccounts(rows);
        setAccount(rows[0]?.account ?? "");
      })
      .catch(() => fail(true));
  }, []);
  return (
    <section className="bi post-board">
      <div className="line">
        <h1>X 投稿の比較</h1>
        {account && (
          <label>
            投稿先
            <select
              value={account}
              onChange={(e) => setAccount(e.target.value)}
            >
              {accounts?.map((a) => (
                <option key={a.account} value={a.account}>
                  {a.account} · {a.name}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      <p>
        公開時刻を起点にした実測値 · 日本時間 ·{" "}
        <a href="/posts">予約と実績を見る</a>
      </p>
      {failed ? (
        <p role="alert">投稿先を取得できませんでした。</p>
      ) : !accounts ? (
        <p>読み込み中…</p>
      ) : !account ? (
        <a href="/connections">投稿先を連携する</a>
      ) : (
        <Comparisons key={account} account={account} />
      )}
    </section>
  );
}
