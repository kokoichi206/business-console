import { useEffect, useState, type FormEvent } from "react";
import { z } from "zod";
import {
  accountInfo,
  channel,
  publication,
  report,
  schedule,
  track,
  type Publication,
} from "@business-console/contracts/social";
import { date, History } from "./History.tsx";
import "./social.css";
async function request(path: string, body?: object) {
  const response = await fetch("/api/social/" + path, {
    redirect: "error",
    ...(body instanceof FormData
      ? { method: "POST", body }
      : body
        ? {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
          }
        : {}),
  });
  if (!response.ok) throw Error(String(response.status));
  const raw: unknown = await response.json();
  return raw;
}
type Info = z.infer<typeof accountInfo>;
const status = {
  checking: "公開確認中",
  submitting: "予約送信中",
  scheduled: "予約済み",
  unknown: "要確認",
  unconfirmed: "公開未確認",
  failed: "失敗",
  published: "公開済み",
  canceling: "取消中",
  canceled: "取消済み",
};
const value = (form: FormData, name: string) =>
  z.string().parse(form.get(name)).trim();
type Submit = (task: () => Promise<string>) => void;
function Setup({ run, accounts }: { run: Submit; accounts: Info[] }) {
  const [options, setOptions] = useState<z.infer<typeof channel>[]>([]);
  const [usage, setUsage] = useState<number>();
  useEffect(() => {
    void request("usage")
      .then((raw) => setUsage(z.object({ used: z.number() }).parse(raw).used))
      .catch(() => setUsage(undefined));
  }, []);
  function bind(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget,
      fields = new FormData(form);
    const token = value(fields, "token");
    run(async () => {
      if (!options.length) {
        const rows = channel
          .array()
          .parse(await request("channels", { token }));
        setOptions(rows);
        return rows.length
          ? "対象の X アカウントを選択してください。"
          : "接続可能な X アカウントがありません。";
      }
      const current = options[Number(value(fields, "channel"))];
      await request("bind", {
        ...current,
        token,
        account: value(fields, "account"),
        expires: value(fields, "expires"),
      });
      form.reset();
      setOptions([]);
      return "Buffer のキーを保存しました。";
    });
  }
  return (
    <>
      <h2>Buffer と X の連携</h2>
      <p>
        今月の X 観測記録は全アカウントで {usage ?? "—"}{" "}
        件です。失敗を含みます。請求額は X Developer Console
        で確認してください。
      </p>
      {accounts.map((a) => {
        const { account } = a;
        return (
          <article key={account}>
            <h3>
              {account} · {a.name}
            </h3>
            <p>
              Buffer の期限 {a.expires}{" "}
              {Date.parse(a.expires) - Date.now() < 30 * 86400000
                ? "（更新してください）"
                : ""}{" "}
              ／ X 認証情報 {a.connected ? "登録済み" : "未登録"}
            </p>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const data = new FormData(e.currentTarget);
                run(async () => {
                  await request("permissions", {
                    account,
                    publish: data.has("publish"),
                    collect: data.has("collect"),
                  });
                  return "権限を保存しました。";
                });
              }}
              key={String(a.publish) + String(a.collect)}
            >
              <label>
                <input
                  name="publish"
                  type="checkbox"
                  defaultChecked={a.publish}
                />
                投稿用 MCP に閲覧と予約・取消を許可
              </label>
              <label>
                <input
                  name="collect"
                  type="checkbox"
                  disabled={!a.connected}
                  defaultChecked={a.collect}
                />
                X の定期取得を有効にする（従量課金）
              </label>
              <button>権限を保存</button>
            </form>
            <details>
              <summary>X の読み取り用認証を設定</summary>
              <p>
                X Developer Console で Web App を選び、コールバック URL に{" "}
                <code>{location.origin}/api/social/x/callback</code>{" "}
                を登録します。OAuth 2.0 の Client ID と Client Secret
                を入力してください。
              </p>
              <p>
                X で許可すると本人確認のために X API を 1
                回呼びます（従量課金）。接続後の定期取得は停止しています。
              </p>
              <form
                autoComplete="off"
                onSubmit={(e) => {
                  e.preventDefault();
                  const form = e.currentTarget,
                    auth = Object.fromEntries(new FormData(form));
                  run(async () => {
                    const result = z
                      .object({
                        url: z.url({
                          protocol: /^https$/,
                          hostname: /^x\.com$/,
                        }),
                      })
                      .parse(await request("x", { account, auth }));
                    form.reset();
                    location.assign(result.url);
                    return "X の認証画面に移動します。";
                  });
                }}
              >
                {Object.entries({
                  clientId: "Client ID",
                  clientSecret: "Client Secret",
                }).map(([name, label]) => (
                  <label key={name}>
                    {label}
                    <input
                      type="password"
                      autoComplete="new-password"
                      required
                      name={name}
                    />
                  </label>
                ))}
                <button>X で認証して本人確認（従量課金）</button>
                {a.connected && (
                  <button
                    type="button"
                    onClick={() =>
                      run(async () => {
                        await request("x", { account, auth: null });
                        return "X の認証情報を削除しました。";
                      })
                    }
                  >
                    認証情報を削除
                  </button>
                )}
              </form>
            </details>
          </article>
        );
      })}
      <details open={!accounts.length}>
        <summary>Buffer のキーを追加・更新</summary>
        <p>
          同じ共通名で更新できるのは同一の X アカウントとチャンネルだけです。
        </p>
        <form onSubmit={bind} autoComplete="off">
          <label>
            Buffer API キー
            <input
              name="token"
              type="password"
              autoComplete="new-password"
              required
              onChange={() => setOptions([])}
            />
          </label>
          {options.length > 0 && (
            <>
              <label>
                X アカウント
                <select name="channel">
                  {options.map((c, i) => (
                    <option value={i} key={c.channel}>
                      {c.name}（{c.user}）
                    </option>
                  ))}
                </select>
              </label>
              <label>
                共通名
                <input
                  name="account"
                  placeholder="sample"
                  pattern="[a-z][a-z0-9_\-]{0,39}"
                  required
                />
              </label>
              <label>
                キーの有効期限
                <input name="expires" type="date" required />
              </label>
            </>
          )}
          <button className="primary">
            {options.length ? "連携を保存" : "チャンネルを確認"}
          </button>
        </form>
      </details>
    </>
  );
}
function Feed({
  a,
  run,
  revision,
}: {
  a: Info;
  run: Submit;
  revision: number;
}) {
  const { account } = a;
  const [items, setItems] = useState<Publication[]>([]);
  const [offset, setOffset] = useState(0);
  const [failed, setFailed] = useState(false);
  const [detail, setDetail] = useState<z.infer<typeof report>>();
  const [selected, select] = useState("");
  useEffect(() => {
    let active = true;
    async function load() {
      const rows = publication.array().parse(
        await request(
          "posts?" +
            new URLSearchParams({
              account,
              offset: String(offset),
            }).toString(),
        ),
      );
      const next = selected
        ? report.parse(
            await request(
              "detail?" +
                new URLSearchParams({
                  account,
                  external_key: selected,
                }).toString(),
            ),
          )
        : undefined;
      if (active) {
        setFailed(false);
        setItems(rows);
        setDetail(next);
      }
    }
    void load().catch(() => {
      if (active) setFailed(true);
    });
    return () => {
      active = false;
    };
  }, [account, offset, selected, revision]);
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget,
      fields = new FormData(form);
    const external_key = value(fields, "external_key");
    run(async () => {
      if (fields.has("post_id")) {
        const input = track.parse({
          account,
          external_key,
          post_id: value(fields, "post_id"),
        });
        const result = report.parse(await request("track", input));
        select(external_key);
        return result.post.latest?.error ?? "公開投稿を取得しました。";
      }
      const input = schedule.parse({
        account,
        external_key,
        landing_url: value(fields, "url"),
        text: value(fields, "text"),
        scheduled_at: new Date(value(fields, "at") + ":00+09:00").toISOString(),
      });
      const video = fields.get("video");
      const body = new FormData();
      body.set("input", JSON.stringify(input));
      if (video instanceof File && video.size) body.set("video", video);
      const result = publication.parse(
        await request("schedule", body.has("video") ? body : input),
      );
      if (result.status === "scheduled") form.reset();
      setOffset(0);
      return status[result.status] + " · " + external_key;
    });
  }
  return (
    <>
      <details>
        <summary>新しい予約</summary>
        <p>
          日本時間で 5 分以上先を指定します。本文中の {"{{link}}"} を計測 URL
          に置換します。予約すると指定時刻に公開されます。
        </p>
        <form onSubmit={submit}>
          <label>
            管理キー
            <input required name="external_key" />
          </label>
          <label>
            公開日時（日本時間）
            <input required type="datetime-local" name="at" />
          </label>
          <label>
            本文
            <textarea name="text" defaultValue={"{{link}}"} required />
          </label>
          <label>
            リンク先
            <input type="url" name="url" required />
          </label>
          <label>
            動画（任意・30 MiB まで）
            <input type="file" accept="video/mp4" name="video" />
          </label>
          <button className="primary">{a.name} に予約する</button>
        </form>
      </details>
      {a.connected && (
        <details>
          <summary>公開済みの投稿を登録</summary>
          <p>
            登録時に X API を 1 回呼びます。定期取得は
            {a.collect ? "有効" : "停止中"}です。
          </p>
          <form onSubmit={submit}>
            <label>
              管理キー
              <input required name="external_key" />
            </label>
            <label>
              X 投稿 ID
              <input required name="post_id" inputMode="numeric" />
            </label>
            <button>登録して取得（従量課金）</button>
          </form>
        </details>
      )}
      {failed ? (
        <p role="alert">投稿を取得できませんでした。</p>
      ) : !items.length ? (
        <p>このページに投稿はありません。</p>
      ) : (
        items.map((p) => {
          const { external_key } = p;
          const latest = p.latest;
          return (
            <article key={external_key}>
              <div className="line">
                <strong>{external_key}</strong>
                <span>{status[p.status]}</span>
              </div>
              <small>{date(p.published ?? p.scheduled)}（日本時間）</small>
              <p className="body">{p.text}</p>
              {p.post_id && (
                <a href={"https://x.com/i/status/" + p.post_id}>X で開く</a>
              )}
              {p.status === "scheduled" && (
                <button
                  onClick={() => {
                    if (confirm(external_key + " の予約を取り消しますか？"))
                      run(async () => {
                        await request("cancel", { account, external_key });
                        return "予約を取り消しました。";
                      });
                  }}
                >
                  予約を取り消す
                </button>
              )}
              {(p.status === "unknown" ||
                p.status === "unconfirmed" ||
                p.status === "failed") && (
                <p>
                  Buffer のキューを確認してください。自動再送は行いません。
                  {(p.status === "unknown" || p.status === "unconfirmed") &&
                    a.connected &&
                    "公開済みなら「公開済みの投稿を登録」で同じ管理キーと X 投稿 ID を指定できます。"}
                </p>
              )}
              {latest && (
                <p>
                  {date(latest.at)} ·{" "}
                  {latest.error ??
                    "表示 " +
                      (latest.metrics?.impression_count ?? "—") +
                      " ／ URL クリック " +
                      (latest.metrics?.url_link_clicks ?? "—")}
                </p>
              )}
              {p.post_id && (
                <button
                  onClick={() =>
                    select(selected === external_key ? "" : external_key)
                  }
                >
                  {selected === external_key ? "履歴を閉じる" : "実績の履歴"}
                </button>
              )}
              {p.status === "unconfirmed" && (
                <button
                  onClick={() =>
                    run(async () => {
                      await request("retry", { account, external_key });
                      return "次回の定期実行で Buffer を確認します。";
                    })
                  }
                >
                  確認を再開
                </button>
              )}
              {a.connected && p.post_id && (!a.collect || p.next === null) && (
                <button
                  onClick={() =>
                    run(async () => {
                      const result = report.parse(
                        await request("observe", { account, external_key }),
                      );
                      return (
                        result.post.latest?.error ?? "投稿を取得しました。"
                      );
                    })
                  }
                >
                  X から 1 回取得（従量課金）
                </button>
              )}
              {selected === external_key &&
                detail?.post.external_key === selected && (
                  <History {...detail} />
                )}
            </article>
          );
        })
      )}
      {offset > 0 && (
        <button onClick={() => setOffset(offset - 50)}>前へ</button>
      )}
      {items.length === 50 && (
        <button onClick={() => setOffset(offset + 50)}>次へ</button>
      )}
    </>
  );
}
export function Social({ settings }: { settings: boolean }) {
  const [accounts, setAccounts] = useState<Info[]>();
  const [selected, select] = useState("");
  const [message, setMessage] = useState(() => {
    if (!settings) return "";
    switch (new URLSearchParams(location.search).get("x")) {
      case "connected":
        return "X と連携しました。定期取得は停止中です。";
      case "credits":
        return "本人確認に必要な X API クレジットが不足しています。";
      case "mismatch":
        return "X のアカウントが Buffer の投稿先と一致しません。連携を変更しませんでした。";
      case "failed":
        return "X との連携に失敗しました。アプリ設定と認証を確認してください。";
      default:
        return "";
    }
  });
  const [busy, setBusy] = useState(false);
  const [revision, bump] = useState(0);
  useEffect(() => {
    let active = true;
    void request("accounts")
      .then((raw) => {
        if (active) setAccounts(accountInfo.array().parse(raw));
      })
      .catch(() => {
        if (active) setMessage("連携を取得できませんでした。");
      });
    return () => {
      active = false;
    };
  }, [revision]);
  const run: Submit = (task) => {
    setBusy(true);
    setMessage("処理中です。");
    void task()
      .then(setMessage)
      .catch((e: unknown) =>
        setMessage(
          e instanceof Error && e.message === "409"
            ? "アカウント・管理キーの重複や予約状態を確認してください。"
            : "操作できませんでした。入力と連携状態を確認し、予約は再送前に Buffer で確認してください。",
        ),
      )
      .finally(() => {
        setBusy(false);
        bump((n) => n + 1);
      });
  };
  const current =
    accounts?.find((a) => a.account === selected) ?? accounts?.[0];
  return (
    <section className="social">
      {message && <p role="status">{message}</p>}
      {accounts && (
        <fieldset disabled={busy}>
          {settings ? (
            <Setup run={run} accounts={accounts} />
          ) : (
            <>
              <div className="line">
                <h2>X の予約と実績</h2>
                <a href="/connections">連携を管理</a>
              </div>
              {current ? (
                <>
                  <label>
                    投稿先
                    <select
                      value={current.account}
                      onChange={(e) => select(e.target.value)}
                    >
                      {accounts.map((a) => (
                        <option key={a.account} value={a.account}>
                          {a.account} · {a.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <Feed
                    key={current.account}
                    a={current}
                    run={run}
                    revision={revision}
                  />
                </>
              ) : (
                <p>連携で Buffer のキーを登録してください。</p>
              )}
            </>
          )}
        </fieldset>
      )}
    </section>
  );
}
