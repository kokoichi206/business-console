import { dateKey } from "@business-console/contracts/time";
import { useEffect, useState } from "react";
import { z } from "zod";
import {
  card,
  definition,
  points,
  sources,
  groups,
  grains,
  charts,
  type Card,
  type Definition,
  type Points,
} from "@business-console/contracts/bi";
import { Choice } from "./components/Choice.tsx";
import "./bi.css";

const initial: Definition = {
  board: "分析",
  title: "",
  source: "events",
  measure: "events",
  chart: "line",
  group: "time",
  grain: "day",
  days: 14,
  frequency: 1440,
  event: "",
  denominator: "",
  path: "",
  channel: "",
  country: "",
  limit: 10,
};
const key = z.object({ id: z.string(), revision: z.string() });
const runs = z.array(
  z.object({
    started: z.number(),
    failure: z.string().nullable(),
    rows: z.number().nullable(),
    bytes: z.number().nullable(),
  }),
);
async function request(path: string, data?: unknown) {
  const res = await fetch("/api/bi/" + path, {
    redirect: "error",
    ...(data === undefined
      ? {}
      : {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(data),
        }),
  });
  if (!res.ok)
    throw Error(
      res.status === 409
        ? "更新中または変更済みです。再読み込みしてください。"
        : "処理できませんでした。接続と集計条件を確認してください。",
    );
  if (res.status === 204) return null;
  const value: unknown = await res.json();
  return value;
}
const load = async () => card.array().parse(await request("cards"));
function date(t: number) {
  return new Date(t).toLocaleString("ja-JP", {
    timeZone: "Asia/Tokyo",
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}
function format(v: number | null) {
  return v === null ? "—" : v.toLocaleString("ja-JP");
}
export function Plot({
  rows,
  chart,
}: {
  rows: Points;
  chart: Definition["chart"];
}) {
  const first = rows[0],
    last = rows.at(-1);
  if (!first || !last) return <p>該当データなし</p>;
  if (chart === "number")
    return <strong className="bi-number">{format(first.value)}</strong>;
  const table = (
    <div className="bi-scroll">
      <table>
        <tbody>
          {rows.map(({ label, value }) => (
            <tr key={label}>
              <th scope="row">{label}</th>
              <td>{format(value)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
  if (chart === "table") return table;
  const peak = Math.max(...rows.map((r) => r.value ?? 0));
  if (chart === "bar")
    return (
      <div className="bi-scroll">
        {rows.map(({ label, value }) => (
          <div className="bi-bar" key={label}>
            <span title={label}>{label}</span>
            <svg height="10" width="100%">
              <rect
                width={(100 * (value ?? 0)) / (peak || 1) + "%"}
                height="10"
                rx="3"
                fill="var(--action)"
              />
            </svg>
            <b>{format(value)}</b>
          </div>
        ))}
      </div>
    );
  const x = (i: number) =>
    rows.length === 1 ? 218 : 60 + (356 * i) / (rows.length - 1);
  const y = (v: number) => 155 - (135 * v) / (peak || 1);
  return (
    <>
      <svg viewBox="0 0 430 190" role="img" aria-label="時系列の推移">
        {[0, 0.5, 1].map((r) => (
          <g key={r}>
            <text x="52" y={y(r * peak) + 4} textAnchor="end">
              {peak || !r
                ? Intl.NumberFormat("ja", { notation: "compact" }).format(
                    r * peak,
                  )
                : ""}
            </text>
            <path d={"M60 " + (155 - r * 135) + "h356"} stroke="var(--line)" />
          </g>
        ))}
        <path
          stroke="var(--action)"
          strokeWidth="2.5"
          fill="none"
          d={rows
            .map(({ value }, i) =>
              value === null
                ? ""
                : (rows[i - 1]?.value == null ? "M" : "L") +
                  x(i) +
                  " " +
                  y(value),
            )
            .join(" ")}
        />
        {rows.map(
          ({ value, label }, i) =>
            value !== null && (
              <circle
                key={label}
                cx={x(i)}
                cy={y(value)}
                r={rows.length > 60 ? 2 : 4}
                fill="var(--action)"
              >
                <title>
                  {label} · {format(value)}
                </title>
              </circle>
            ),
        )}
        <text x="60" y="182">
          {first.label.slice(5)}
        </text>
        {rows.length > 1 && (
          <text x="416" y="182" textAnchor="end">
            {last.label.slice(5)}
          </text>
        )}
      </svg>
      <details>
        <summary>集計値を見る</summary>
        {table}
      </details>
    </>
  );
}
function Editor({
  draft,
  change,
}: {
  draft: Definition;
  change: (q: Definition) => void;
}) {
  const q = draft,
    s = sources[q.source];
  function pick(
    field: keyof Definition,
    name: string,
    options: Record<string, string>,
  ) {
    return (
      <div>
        <small>{name}</small>
        <Choice
          name={name}
          choices={Object.entries(options)}
          value={String(q[field])}
          onChange={(v) => {
            if (field === "source") {
              const source = definition.shape.source.parse(v);
              change({
                ...initial,
                title: q.title,
                board: q.board,
                days: source === "stream" ? 1 : q.days,
                grain: source === "stream" ? "half" : "day",
                frequency: source === "stream" ? 15 : q.frequency,
                source,
                measure: definition.shape.measure.parse(
                  Object.keys(sources[source].measures)[0],
                ),
              });
            } else
              change({
                ...q,
                [field]: field === "frequency" ? Number(v) : v,
                ...(field === "group" &&
                v !== "time" &&
                (q.chart === "line" || q.chart === "number")
                  ? { chart: "bar" as const }
                  : {}),
                ...(field === "measure" && v === "ratio" && q.group === "event"
                  ? { group: "time" as const }
                  : {}),
                ...(field === "measure" && v !== "ratio"
                  ? { denominator: "" }
                  : {}),
              });
          }}
        />
      </div>
    );
  }
  function input(field: keyof Definition, name: string) {
    return (
      <label>
        {name}
        <input
          type={typeof q[field] === "number" ? "number" : "text"}
          value={q[field]}
          onChange={(e) =>
            change({
              ...q,
              [field]:
                typeof q[field] === "number"
                  ? Number(e.target.value)
                  : e.target.value,
            })
          }
        />
      </label>
    );
  }
  return (
    <div className="bi-fields">
      {input("board", "ボード名（新しい名前で作成）")}
      {input("title", "グラフ名")}
      {pick(
        "source",
        "データソース",
        Object.fromEntries(
          Object.entries(sources).map(([k, v]) => [k, v.label]),
        ),
      )}
      {pick("measure", "指標", s.measures)}
      {pick(
        "group",
        "集計軸",
        Object.fromEntries(
          s.groups
            .filter((g) => g !== "event" || (!q.event && q.measure !== "ratio"))
            .map((g) => [g, groups[g]]),
        ),
      )}
      {q.group === "time" &&
        q.source !== "audience" &&
        q.chart !== "number" &&
        pick(
          "grain",
          "粒度",
          q.source === "stream"
            ? { half: "30 分", hour: "1 時間", day: "日" }
            : q.source === "channels"
              ? { day: "日", week: "週" }
              : grains,
        )}
      {q.source !== "stream" && input("days", "今日を含む日数（1〜90）")}
      {q.group !== "time" && input("limit", "上位件数（1〜50）")}
      {input("path", "ページパス（完全一致）")}
      {(q.source === "stream" ||
        q.source === "events" ||
        q.source === "channels") &&
        q.group !== "event" &&
        input(
          "event",
          q.measure === "ratio" ? "分子のイベント名" : "イベント名",
        )}
      {q.measure === "ratio" && input("denominator", "分母のイベント名")}
      {q.source === "channels" && input("channel", "流入チャネル")}
      {(q.source === "traffic" || q.source === "html") &&
        input("country", "国コード")}
      {pick(
        "chart",
        "表示",
        Object.fromEntries(
          Object.entries(charts).filter(
            ([k]) =>
              (q.group === "time" || (k !== "line" && k !== "number")) &&
              (q.source !== "audience" || k !== "number"),
          ),
        ),
      )}
      {pick("frequency", "更新間隔", {
        0: "手動",
        15: "15 分",
        60: "1 時間",
        1440: "毎日",
      })}
    </div>
  );
}
export function BI() {
  const [cards, set] = useState<Card[]>(),
    [selected, select] = useState(""),
    [error, fail] = useState(""),
    [busy, lock] = useState(false);
  const [draft, edit] = useState<Definition>(),
    [previous, keep] = useState<Card>(),
    [preview, show] = useState<Points>(),
    [history, log] = useState<{ id: string; list: z.infer<typeof runs> }>();
  useEffect(() => {
    void load()
      .then(set)
      .catch(() => fail("保存したグラフを読み込めませんでした。"));
  }, []);
  const [include, setInclude] = useState(true);
  const [today, setToday] = useState(() => dateKey(new Date()));
  const streaming = cards?.some((c) => c.definition.source === "stream");
  useEffect(() => {
    if (!streaming || draft || busy) return;
    let current = true;
    function reload() {
      setToday(dateKey(new Date()));
      if (document.hidden) return;
      void load()
        .then((rows) => {
          if (current) set(rows);
        })
        .catch(() => {
          if (current) fail("保存結果の再取得に失敗しました。");
        });
    }
    const timer = setInterval(reload, 60000);
    document.addEventListener("visibilitychange", reload);
    return () => {
      current = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", reload);
    };
  }, [streaming, draft, busy]);
  const names = [...new Set(cards?.map((c) => c.definition.board))];
  const board = names.includes(selected)
    ? selected
    : (names[0] ?? initial.board);
  function action(f: () => Promise<void>) {
    lock(true);
    fail("");
    void f()
      .catch((e: unknown) =>
        fail(e instanceof Error ? e.message : "更新できませんでした。"),
      )
      .finally(() => lock(false));
  }
  function open(d: Definition, c?: Card) {
    edit(d);
    keep(c);
    show(undefined);
    fail("");
    window.scrollTo(0, 0);
  }
  async function run(k: z.infer<typeof key>) {
    await request("run", key.parse(k));
    set(await load());
    log(undefined);
  }
  const valid = definition.safeParse(draft);
  return (
    <div className="bi">
      <div className="line">
        <h1>分析ボード</h1>
        {!draft && (
          <button
            className="primary"
            onClick={() => open({ ...initial, board })}
          >
            ＋ グラフを追加
          </button>
        )}
      </div>
      <p>BigQuery の保存結果 · 日本時間 · 欠測期間は集計対象外</p>
      {error && <p role="alert">{error}</p>}
      {draft ? (
        <fieldset disabled={busy}>
          <Editor
            draft={draft}
            change={(q) => {
              edit(q);
              show(undefined);
            }}
          />
          {!valid.success && draft.title && (
            <p>条件を確認してください。時系列は最大 720 点です。</p>
          )}
          <div className="bi-tools">
            <button
              disabled={!valid.success}
              onClick={() =>
                action(async () =>
                  show(
                    z
                      .object({ data: points })
                      .parse(await request("preview", draft)).data,
                  ),
                )
              }
            >
              試行
            </button>
            <button
              className="primary"
              disabled={!valid.success}
              onClick={() =>
                action(async () => {
                  const saved = key.parse(
                    await request("save", {
                      definition: draft,
                      previous: previous && key.parse(previous),
                    }),
                  );
                  select(draft.board.trim());
                  edit(undefined);
                  set(await load());
                  await run(saved);
                })
              }
            >
              保存して実行
            </button>
            <button onClick={() => edit(undefined)}>キャンセル</button>
          </div>
          {preview && <Plot rows={preview} chart={draft.chart} />}
        </fieldset>
      ) : (
        <>
          {cards?.some(
            (c) =>
              c.definition.board === board && c.definition.source === "stream",
          ) && (
            <label className="bi-toggle">
              <input
                type="checkbox"
                checked={include}
                onChange={(e) => setInclude(e.target.checked)}
              />{" "}
              今日の速報を含む（暫定値）
            </label>
          )}
          {names.length > 0 && (
            <Choice
              name="ボード"
              choices={names.map((n) => [n, n])}
              value={board}
              onChange={select}
            />
          )}
          {!cards && !error && <p>読み込み中…</p>}
          {cards?.length === 0 && (
            <p>グラフを追加するとボードが作成されます。</p>
          )}
          <div className="bi-grid">
            {cards
              ?.filter(
                (c) =>
                  c.definition.board === board &&
                  (include || c.definition.source !== "stream"),
              )
              .sort(
                (a, b) =>
                  Number(b.definition.source === "stream") -
                  Number(a.definition.source === "stream"),
              )
              .map((c) => {
                const d = c.definition;
                return (
                  <article
                    key={c.id}
                    className={d.chart === "number" ? "kpi" : ""}
                  >
                    <small>
                      {sources[d.source].label} · {d.days} 日間
                    </small>
                    <h2>{d.title}</h2>
                    {d.source === "stream" &&
                    (c.result === null ||
                      (c.through !== null && !c.through.startsWith(today))) ? (
                      <p>本日のデータ待ち</p>
                    ) : (
                      c.result && <Plot rows={c.result} chart={d.chart} />
                    )}
                    <footer>
                      {c.through && <div>最終データ {c.through}</div>}
                      {c.updated ? "取得 " + date(c.updated) : "未取得"} ·{" "}
                      {d.frequency === 1440
                        ? "毎日"
                        : d.frequency
                          ? d.frequency + " 分ごと"
                          : "手動"}
                      {c.failure && (
                        <p role="alert">
                          {c.attempted && date(c.attempted)} {c.failure}
                        </p>
                      )}
                      <details>
                        <summary>更新・編集・履歴</summary>
                        <fieldset disabled={busy} className="bi-tools">
                          <button
                            disabled={c.running}
                            onClick={() => action(() => run(c))}
                          >
                            {c.running ? "実行中" : "更新"}
                          </button>
                          <button onClick={() => open(d, c)}>編集</button>
                          <button
                            onClick={() =>
                              open({ ...d, title: d.title + " のコピー" })
                            }
                          >
                            複製
                          </button>
                          <button
                            onClick={() =>
                              action(async () =>
                                log({
                                  id: c.id,
                                  list: runs.parse(
                                    await request("history/" + c.id),
                                  ),
                                }),
                              )
                            }
                          >
                            履歴
                          </button>
                          <button
                            onClick={() => {
                              if (
                                confirm(d.title + " と実行履歴を削除しますか？")
                              )
                                action(async () => {
                                  await request("delete", key.parse(c));
                                  set(await load());
                                });
                            }}
                          >
                            削除
                          </button>
                        </fieldset>
                        {history?.id === c.id &&
                          (history.list.length
                            ? history.list.map((r) => (
                                <div key={r.started}>
                                  {date(r.started)} ·{" "}
                                  {r.failure ??
                                    r.rows + " 行 / " + format(r.bytes) + " B"}
                                </div>
                              ))
                            : "履歴なし")}
                      </details>
                    </footer>
                  </article>
                );
              })}
          </div>
        </>
      )}
    </div>
  );
}
