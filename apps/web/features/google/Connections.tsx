import { request } from "./request.ts";
import { useEffect, useState } from "react";
import { z } from "zod";
import {
  account,
  connections,
  type Account,
  type Connections as Status,
  type Report,
  type Service,
} from "@business-console/contracts/google";
import { jst } from "@business-console/contracts/time";
import { RefreshButton } from "../../components/RefreshButton.tsx";
import { formatCount } from "../../formatCount.ts";

const labels = { youtube: "YouTube", adsense: "AdSense" };
function DailyReport({ report }: { report: Report }) {
  if (!report.rows.length)
    return <p>集計期間に報告されたデータはありません。</p>;
  const youtube = report.service === "youtube";
  const columns = youtube
    ? ["日付", "再生回数", "視聴時間（分）", "登録", "解除"]
    : [
        "日付",
        "ホスト",
        "推定収益（" + report.currency + "）",
        "ページビュー",
        "クリック",
      ];
  return (
    <>
      <p>
        {report.start} 〜 {report.end} の取得分。
        {youtube
          ? "未反映の日は含みません。"
          : "収益は後日調整されることがあります。"}
      </p>
      <div
        className="google-scroll"
        tabIndex={0}
        role="region"
        aria-label="日別実績"
      >
        <table>
          <thead>
            <tr>
              {columns.map((title) => (
                <th scope="col" key={title}>
                  {title}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {[...report.rows]
              .sort((a, b) => b.day.localeCompare(a.day))
              .map((row) => (
                <tr key={row.day + ("domain" in row ? row.domain : "")}>
                  <th scope="row">{row.day}</th>
                  {"domain" in row ? (
                    <>
                      <td>{row.domain}</td>
                      <td>
                        {row.earnings.toLocaleString("ja-JP", {
                          maximumFractionDigits: 6,
                        })}
                      </td>
                      <td>{formatCount(row.views)}</td>
                      <td>{formatCount(row.clicks)}</td>
                    </>
                  ) : (
                    <>
                      <td>{formatCount(row.views)}</td>
                      <td>{formatCount(row.minutes)}</td>
                      <td>{formatCount(row.gained)}</td>
                      <td>{formatCount(row.lost)}</td>
                    </>
                  )}
                </tr>
              ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

export function Connections({
  query,
  report,
}: {
  query: URLSearchParams;
  report?: Service;
}) {
  const result = report ? null : query.get("google");
  const [state, setState] = useState<Status>();
  const [choices, setChoices] = useState<Account[]>();
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    void request("")
      .then((v) => setState(connections.parse(v)))
      .catch(() => setError("接続状況を取得できませんでした。"));
    if (result === "choose")
      void request("/choices")
        .then((v) => setChoices(account.array().parse(v)))
        .catch(() =>
          setError(
            "接続候補を取得できませんでした。もう一度追加してください。",
          ),
        );
  }, [result]);
  async function perform(
    action: "start" | "connect" | "sync" | "cancel" | "remove",
    service?: Service,
    id?: string,
  ) {
    setBusy(id ?? action);
    setError("");
    try {
      const value = await request("/" + action, { service, id });
      if (action === "start") {
        location.assign(z.object({ url: z.url() }).parse(value).url);
        return;
      }
      if (action === "cancel" || action === "connect") {
        location.replace("/connections");
        return;
      }
      setState(connections.parse(await request("")));
    } catch {
      setError(
        "操作を完了できませんでした。接続状況と Google の閲覧権限を確認してください。",
      );
      if (action === "sync" || action === "connect") {
        const latest = await request("").catch(() => null);
        if (latest) setState(connections.parse(latest));
      }
    } finally {
      setBusy("");
    }
  }
  return (
    <section className="connections">
      <h1>{report ? labels[report] + " の日別実績" : "Google 連携"}</h1>
      <p>
        この機能は YouTube API サービスと AdSense Management API を使用します。
        <a
          href="https://github.com/kokoichi206/business-console/blob/main/PRIVACY.md"
          target="_blank"
          rel="noreferrer"
        >
          データの取り扱い
        </a>
        ・
        <a
          href="https://www.youtube.com/t/terms"
          target="_blank"
          rel="noreferrer"
        >
          YouTube 利用規約
        </a>
      </p>
      <p>
        選択したチャンネルと広告アカウントの実績を 6
        時間ごとに取得します。集計期間は各サービスの昨日までの 28 日間です。
      </p>
      {result === "failed" && (
        <p role="alert">
          Google の認証が完了しませんでした。もう一度追加してください。
        </p>
      )}
      {result === "scope" && (
        <p role="alert">
          必要な閲覧権限が不足しています。もう一度追加してください。
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      {!state && !error && (
        <div className="loading" aria-label="接続状況を確認中" />
      )}
      {state && !state.configured && <p>Google の認証設定が必要です。</p>}
      {result === "choose" && (
        <section className="choose-google">
          <h2>接続先を確認</h2>
          <p>
            名前と ID を確認して 10 分以内に選んでください。同じ ID
            を選ぶと再接続します。
          </p>
          {choices?.length === 0 && (
            <p>接続できるアカウントが見つかりませんでした。</p>
          )}
          {choices?.map((a) => (
            <div className="line" key={a.id}>
              <div>
                {labels[a.service]}　{a.name}
                <small>{a.id}</small>
              </div>
              <button
                className="primary"
                disabled={!!busy}
                onClick={() => void perform("connect", a.service, a.id)}
              >
                接続する
              </button>
            </div>
          ))}
          <button disabled={!!busy} onClick={() => void perform("cancel")}>
            キャンセル
          </button>
        </section>
      )}
      {state &&
        (report ? [report] : (["youtube", "adsense"] as const)).map(
          (service) => {
            const list = state.accounts.filter((a) => a.service === service);
            return (
              <section key={service}>
                <div className="line">
                  {report ? (
                    <a href="/connections">連携を管理</a>
                  ) : (
                    <h2>{labels[service]}</h2>
                  )}
                  {!report && state.configured && (
                    <button
                      disabled={!!busy}
                      onClick={() => void perform("start", service)}
                    >
                      {service === "youtube"
                        ? "チャンネルを追加"
                        : "広告アカウントを追加"}
                    </button>
                  )}
                </div>
                {!report && list.length > 0 && (
                  <a href={"/bi?view=" + service}>日別実績を見る</a>
                )}
                {!list.length && (
                  <p>
                    {service === "youtube"
                      ? "再生回数、視聴時間、登録と解除を日別に確認できます。"
                      : "ホストごとの推定収益、ページビュー、クリック数を確認できます。"}
                  </p>
                )}
                {list.map((a) => (
                  <article key={a.id}>
                    <div className="line">
                      <h3>{a.name}</h3>
                      <RefreshButton
                        target={a.name + " の実績"}
                        busy={busy === a.id}
                        onClick={() => void perform("sync", service, a.id)}
                      />
                    </div>
                    <small>
                      {a.id}　集計時間帯 {a.zone}
                    </small>
                    {a.attempted?.getTime() !== a.fetched?.getTime() && (
                      <p role="alert">
                        更新に失敗しました。
                        {report && a.report
                          ? "前回の実績を表示しています。"
                          : ""}
                        権限が切れた場合は同じ接続先を追加してください。
                      </p>
                    )}
                    {a.fetched !== null && (
                      <small>
                        取得日時 {jst(a.fetched).format("YYYY-MM-DD HH:mm")}
                        （日本時間）
                      </small>
                    )}
                    {report &&
                      (a.report ? (
                        <DailyReport report={a.report} />
                      ) : (
                        a.attempted === null && <p>未取得です。</p>
                      ))}
                    {!report && (
                      <details>
                        <summary>接続の管理</summary>
                        <p>
                          解除するとこの接続先の認証情報と集計を削除します。Google
                          側の許可は
                          <a
                            href="https://myaccount.google.com/connections"
                            target="_blank"
                            rel="noreferrer"
                          >
                            アカウント設定
                          </a>
                          で管理できます。
                        </p>
                        <button
                          disabled={!!busy}
                          onClick={() => {
                            if (
                              confirm(
                                a.name +
                                  " の接続を解除し、保存済みの集計を削除しますか？",
                              )
                            )
                              void perform("remove", service, a.id);
                          }}
                        >
                          接続を解除
                        </button>
                      </details>
                    )}
                  </article>
                ))}
              </section>
            );
          },
        )}
    </section>
  );
}
