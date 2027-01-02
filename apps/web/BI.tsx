import { dateKey } from "@business-console/contracts/time";
import { useEffect, useState } from "react";
import { z } from "zod";
import {
  card,
  page,
  pageSize,
  versions,
  type BoardPage,
  type CardFilter,
  sameQuery,
  preset,
  tags,
  type Preset,
  type SqlDefinition,
  definition,
  chartResult,
  intervals,
  type ChartResult,
  sources,
  groups,
  grains,
  charts,
  type Card,
  type Definition,
  type Points,
} from "@business-console/contracts/bi";
import { SeriesInput } from "./features/bi/SeriesInput.tsx";
import { SeriesPlot } from "./features/bi/SeriesPlot.tsx";
import { SqlInput } from "./features/bi/SqlInput.tsx";
import {
  Library,
  readFilter,
  tabNames,
  type LibraryControls,
} from "./features/bi/Library.tsx";

const initial: Preset = {
  board: "分析",
  title: "",
  source: "events",
  measure: "events",
  chart: "line",
  group: "time",
  grain: "day",
  days: 14,
  frequency: 0,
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
async function request(path: string, data?: unknown, signal?: AbortSignal) {
  const res = await fetch("/api/bi/" + path, {
    redirect: "error",
    signal: signal ?? null,
    ...(data === undefined
      ? {}
      : {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(data),
        }),
  });
  if (res.status === 422) {
    const error: unknown = await res.json();
    throw Error(z.object({ message: z.string() }).parse(error).message);
  }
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
async function load(filter: CardFilter, signal: AbortSignal) {
  const first = !filter.board && filter.include && !filter.offset;
  return page.parse(await request("cards", first ? undefined : filter, signal));
}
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
function ResultPlot({
  result,
  definition: d,
}: {
  result: ChartResult;
  definition: Definition;
}) {
  if (Array.isArray(result)) return <Plot rows={result} chart={d.chart} />;
  if (d.source === "series")
    return <SeriesPlot series={d.series} rows={result.rows} />;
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
  if (chart === "number" && rows.length > 1)
    return (
      <p>数値の表示には 1 行だけ返すか、表やグラフに切り替えてください。</p>
    );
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
  const values = rows.map((r) => r.value ?? 0);
  const peak = Math.max(0, ...values);
  const low = Math.min(0, ...values);
  const range = peak - low;
  const proportion = (value: number) => (value - low) / (range || 1);
  const axisLabel = (label: string) =>
    label.replace(/^\d{4}-/, "").slice(0, 18);
  if (chart === "bar")
    return (
      <div className="bi-scroll">
        {rows.map(({ label, value }) => (
          <div className="bi-bar" key={label}>
            <span title={label}>{label}</span>
            <svg height="10" width="100%">
              <rect
                x={100 * proportion(Math.min(0, value ?? 0)) + "%"}
                width={(100 * Math.abs(value ?? 0)) / (range || 1) + "%"}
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
  const y = (v: number) => 155 - 135 * proportion(v);
  return (
    <>
      <svg viewBox="0 0 430 190" role="img" aria-label="時系列の推移">
        {[0, 0.5, 1].map((r) => (
          <g key={r}>
            <text x="52" y={y(low + r * range) + 4} textAnchor="end">
              {range || !r
                ? Intl.NumberFormat("ja", { notation: "compact" }).format(
                    low + r * range,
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
          {axisLabel(first.label)}
        </text>
        {rows.length > 1 && (
          <text x="416" y="182" textAnchor="end">
            {axisLabel(last.label)}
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
function PresetFields({
  draft,
  change,
}: {
  draft: Preset;
  change: (q: Preset) => void;
}) {
  const q = draft,
    s = sources[q.source];
  function pick(
    field: keyof Preset,
    name: string,
    options: Record<string, string>,
  ) {
    return (
      <div>
        <small>{name}</small>
        <select
          aria-label={name}
          value={String(q[field])}
          onChange={(e) => {
            const v = e.target.value;
            if (field === "source") {
              const source = preset.shape.source.parse(v);
              change({
                ...initial,
                title: q.title,
                board: q.board,
                days: source === "stream" ? 1 : q.days,
                grain: source === "stream" ? "half" : "day",
                frequency: source === "stream" ? 15 : q.frequency,
                source,
                measure: preset.shape.measure.parse(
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
        >
          {Object.entries(options).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </div>
    );
  }
  function input(field: keyof Preset, name: string) {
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
    </div>
  );
}
export function BI({ selection, select: choose, follow }: LibraryControls) {
  const [result, set] = useState<BoardPage>(),
    [offset, move] = useState(0),
    [include, setInclude] = useState(true),
    [refresh, update] = useState(0),
    [loading, wait] = useState(true),
    [extra, setExtra] = useState<string[]>([]),
    [tagInput, typeTags] = useState(""),
    [saved, remember] = useState(readFilter),
    [error, fail] = useState(""),
    [readError, setReadError] = useState(""),
    [busy, lock] = useState(false);
  const [draft, edit] = useState<Definition>(),
    [previous, keep] = useState<Card>(),
    [preview, show] = useState<ChartResult>(),
    [history, log] = useState<{ id: string; list: z.infer<typeof runs> }>();
  function select(value: typeof selection) {
    choose(value);
    move(0);
  }
  function reload() {
    update((v) => v + 1);
  }
  const [today, setToday] = useState(() => dateKey(new Date()));
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setReadError("");
    wait(true);
    void load({ ...selection, include, offset }, signal)
      .then((value) => {
        if (signal.aborted) return;
        if (offset && offset >= value.total) {
          move(
            Math.max(0, Math.floor((value.total - 1) / pageSize) * pageSize),
          );
          return;
        }
        set(value);
        setToday(dateKey(new Date()));
        wait(false);
      })
      .catch(() => {
        if (signal.aborted) return;
        set(undefined);
        wait(false);
        setReadError("保存したグラフを読み込めませんでした。");
      });
    return () => controller.abort();
  }, [selection, include, offset, refresh]);
  const visible = loading ? undefined : result?.cards;
  useEffect(() => {
    const live = visible?.filter((c) => c.definition.source === "stream");
    if (!live?.length || draft || busy) return;
    const seen = versions.parse(live);
    const controller = new AbortController();
    const { signal } = controller;
    let pending = false;
    function poll() {
      if (document.hidden || pending) return;
      pending = true;
      setToday(dateKey(new Date()));
      void request("changes", seen, signal)
        .then((raw) => {
          if (signal.aborted) return;
          const changes = card.array().nullable().parse(raw);
          setReadError("");
          if (changes === null) {
            reload();
            return;
          }
          if (changes.length)
            set(
              (current) =>
                current && {
                  ...current,
                  cards: current.cards.map(
                    (c) => changes.find((change) => change.id === c.id) ?? c,
                  ),
                },
            );
        })
        .catch(() => {
          if (!signal.aborted) setReadError("速報の更新に失敗しました。");
        })
        .finally(() => {
          pending = false;
        });
    }
    const timer = setInterval(poll, 60000);
    document.addEventListener("visibilitychange", poll);
    return () => {
      controller.abort();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", poll);
    };
  }, [visible, draft, busy]);
  const names = tabNames([
    ...(selection.board ? [selection.board] : []),
    ...(result?.tags ?? []),
  ]);
  const selected = draft ? [draft.board, ...extra].filter(Boolean) : [];
  const pendingTag = tagInput.trim();
  function changeTags(values: string[]) {
    if (!draft) return;
    edit({ ...draft, board: values[0] ?? "" });
    setExtra(values.slice(1));
    typeTags("");
  }
  const tagList = [
    ...new Set([...selected, ...(pendingTag ? [pendingTag] : [])]),
  ];
  const parsedTags = tags.safeParse(tagList);
  function action(f: () => Promise<void>) {
    lock(true);
    fail("");
    void f()
      .catch((e: unknown) =>
        fail(e instanceof Error ? e.message : "更新できませんでした。"),
      )
      .finally(() => lock(false));
  }
  function open(d: Definition, c?: Card, values = c?.tags ?? []) {
    typeTags("");
    setExtra(values);
    edit(d);
    keep(c);
    show(undefined);
    fail("");
    window.scrollTo(0, 0);
  }
  async function run(k: z.infer<typeof key>) {
    try {
      await request("run", key.parse(k));
    } finally {
      reload();
    }
    log(undefined);
  }
  const valid = definition.safeParse(draft && { ...draft, board: tagList[0] });
  const trial = definition.safeParse(
    draft && { ...draft, board: "確認", title: "確認" },
  );
  function change(q: Definition) {
    if (draft && !sameQuery(draft, q)) show(undefined);
    edit(q);
    fail("");
  }
  function setSource(source: SqlDefinition["source"] | "preset" | "series") {
    if (!draft) return;
    if (
      ("sql" in draft || draft.source === "series"
        ? draft.source
        : "preset") === source
    )
      return;
    if (source === "series") {
      const first = "sql" in draft ? draft.source : "bigquery";
      change({
        board: draft.board,
        title: draft.title,
        frequency: draft.frequency,
        source,
        chart: "line",
        interval: 60,
        series: [
          {
            name: "系列 1",
            axis: "left",
            source: first,
            sql: "sql" in draft ? draft.sql : "",
          },
          {
            name: "系列 2",
            axis: "right",
            source: first === "d1" ? "bigquery" : "d1",
            sql: "",
          },
        ],
      });
      return;
    }
    if (
      (("sql" in draft && draft.sql.trim()) ||
        (draft.source === "series" &&
          draft.series.some((s) => s.sql.trim()))) &&
      !confirm("入力した SQL を消してデータソースを切り替えますか？")
    )
      return;
    const props = {
      board: draft.board,
      title: draft.title,
      frequency: draft.frequency,
    };
    change(
      source === "preset"
        ? { ...initial, ...props }
        : {
            ...props,
            source,
            sql: "",
            chart: source === "d1" ? "bar" : "line",
          },
    );
  }
  function tryQuery() {
    if (!trial.success || busy) return;
    show(undefined);
    action(async () =>
      show(
        z
          .object({ data: chartResult })
          .parse(await request("preview", trial.data)).data,
      ),
    );
  }

  const rerun =
    !previous || !valid.success || !sameQuery(previous.definition, valid.data);
  return (
    <div className="bi">
      <div className="line">
        <h1>
          {draft ? (previous ? "グラフを編集" : "グラフを追加") : "分析ボード"}
        </h1>
        {draft && (
          <button disabled={busy} onClick={() => edit(undefined)}>
            キャンセル
          </button>
        )}
        {!draft && (
          <button
            className="primary"
            onClick={() =>
              open({
                title: "",
                board: selection.board,
                source: selection.board === "SNS" ? "d1" : "bigquery",
                chart: selection.board === "SNS" ? "bar" : "line",
                frequency: 0,
                sql: "",
              })
            }
          >
            ＋ グラフを追加
          </button>
        )}
      </div>

      {error && <p role="alert">{error}</p>}
      {readError && !draft && <p role="alert">{readError}</p>}
      {draft ? (
        <fieldset disabled={busy}>
          <div className="bi-workspace">
            <div className="bi-query">
              <div className="bi-modes" role="group" aria-label="データソース">
                {(["bigquery", "d1", "series", "preset"] as const).map(
                  (src, i) => (
                    <button
                      key={src}
                      aria-pressed={
                        ("sql" in draft || draft.source === "series"
                          ? draft.source
                          : "preset") === src
                      }
                      onClick={() => setSource(src)}
                    >
                      {
                        ["BigQuery", "D1 投稿実績", "複数系列", "項目から作成"][
                          i
                        ]
                      }
                    </button>
                  ),
                )}
              </div>
              {draft.source === "series" ? (
                <SeriesInput draft={draft} change={change} execute={tryQuery} />
              ) : "sql" in draft ? (
                <SqlInput draft={draft} change={change} execute={tryQuery} />
              ) : (
                <PresetFields draft={draft} change={change} />
              )}
              <div className="bi-trial">
                <button disabled={!trial.success} onClick={tryQuery}>
                  {draft.source === "series"
                    ? "全系列を実行"
                    : "sql" in draft
                      ? "SQL を実行"
                      : "試行"}
                </button>
                <small>
                  {draft.source === "series"
                    ? draft.series.some((s) => s.source === "bigquery")
                      ? "BigQuery " +
                        draft.series.filter((s) => s.source === "bigquery")
                          .length +
                        " 本 · 各 512 MiB まで"
                      : "投稿実績のコピーを読み取ります"
                    : draft.source === "d1"
                      ? "投稿実績のコピーを読み取ります"
                      : "BigQuery を実行します（上限 512 MiB）"}
                </small>
              </div>
              {!trial.success && (!("sql" in draft) || draft.sql.trim()) && (
                <p role="alert">
                  {draft.source === "series"
                    ? "各系列に名前と読み取り専用の SELECT 文が必要です。系列名は重複できません。"
                    : "sql" in draft
                      ? "読み取り専用の SELECT または WITH を 1 文だけ入力してください（12,000 文字まで）。"
                      : "集計条件を確認してください。時系列は最大 720 点です。"}
                </p>
              )}
              <div className="bi-preview" aria-live="polite">
                <h2>
                  プレビュー
                  {preview &&
                    " · " +
                      (Array.isArray(preview)
                        ? preview.length
                        : preview.rows.length) +
                      " 件"}
                </h2>
                {preview ? (
                  <ResultPlot result={preview} definition={draft} />
                ) : (
                  <p>
                    {busy
                      ? "処理中…"
                      : "実行すると、ここに結果が表示されます。"}
                  </p>
                )}
              </div>
            </div>
            <div className="bi-settings">
              <label>
                グラフ名
                <input
                  value={draft.title}
                  maxLength={60}
                  placeholder="例　日別のプレイ開始数"
                  onChange={(e) => edit({ ...draft, title: e.target.value })}
                />
              </label>
              <div className="bi-tab-edit">
                <strong>表示するタブ</strong>
                <small>複数選ぶと、どのタブにも表示されます。</small>
                <div role="group" aria-label="グラフのタグ" className="bi-tags">
                  {[...new Set([...names, ...selected])].map((tag) => {
                    const active = selected.includes(tag);
                    return (
                      <button
                        key={tag}
                        aria-pressed={active}
                        onClick={() =>
                          changeTags(
                            active
                              ? selected.filter((t) => t !== tag)
                              : [...selected, tag],
                          )
                        }
                      >
                        {tag}
                      </button>
                    );
                  })}
                </div>
                <div className="bi-new-tag">
                  <input
                    aria-label="新しいタグ"
                    value={tagInput}
                    maxLength={60}
                    placeholder="新しいタブ名"
                    onChange={(e) => typeTags(e.target.value)}
                    onKeyDown={(e) => {
                      if (
                        e.key === "Enter" &&
                        !e.nativeEvent.isComposing &&
                        pendingTag &&
                        parsedTags.success
                      )
                        changeTags(tagList);
                    }}
                  />
                  <button
                    disabled={!pendingTag || !parsedTags.success}
                    onClick={() => changeTags(tagList)}
                  >
                    追加
                  </button>
                </div>
                {!parsedTags.success && (
                  <p role="alert">
                    「すべて」とカンマは使えません。タブは 20 件までです。
                  </p>
                )}
              </div>
              {draft.source !== "series" && (
                <label>
                  表示形式
                  <select
                    value={draft.chart}
                    onChange={(e) =>
                      change({
                        ...draft,
                        chart: preset.shape.chart.parse(e.target.value),
                      })
                    }
                  >
                    {Object.entries(charts)
                      .filter(
                        ([k]) =>
                          "sql" in draft ||
                          ((draft.group === "time" ||
                            !["line", "number"].includes(k)) &&
                            (draft.source !== "audience" || k !== "number")),
                      )
                      .map(([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ))}
                  </select>
                </label>
              )}
              <label>
                更新間隔
                <select
                  value={draft.frequency}
                  onChange={(e) =>
                    edit({
                      ...draft,
                      frequency: preset.shape.frequency.parse(
                        Number(e.target.value),
                      ),
                    })
                  }
                >
                  <option value="0">手動のみ</option>
                  <option value="15">15 分ごと</option>
                  <option value="60">1 時間ごと</option>
                  <option value="1440">毎日</option>
                </select>
              </label>
              <div className="bi-save">
                {(!draft.title.trim() || !tagList.length) && (
                  <p>グラフ名を入力して、表示するタブを選んでください。</p>
                )}
                {preview && rerun && <p>保存時にもう一度実行します。</p>}
                <button
                  className="primary"
                  disabled={!valid.success || !parsedTags.success}
                  onClick={() =>
                    action(async () => {
                      if (!valid.success || !parsedTags.success) return;
                      const result = key
                        .extend({
                          needsRun: z.boolean(),
                          offset: z.int().nonnegative(),
                        })
                        .parse(
                          await request("save", {
                            definition: valid.data,
                            tags: parsedTags.data.slice(1),
                            previous: previous && key.parse(previous),
                          }),
                        );
                      if (
                        previous &&
                        previous.definition.board === valid.data.board &&
                        (selection.board === "" ||
                          tagList.includes(selection.board)) &&
                        (previous.definition.source === "stream") ===
                          (valid.data.source === "stream")
                      ) {
                        if (!result.needsRun) reload();
                      } else {
                        setInclude(true);
                        choose({ board: valid.data.board });
                        move(result.offset);
                      }
                      edit(undefined);
                      if (result.needsRun) await run(result);
                    })
                  }
                >
                  {rerun ? "保存して実行" : "保存（再集計なし）"}
                </button>
              </div>
            </div>
          </div>
        </fieldset>
      ) : (
        <>
          <Library
            selection={selection}
            select={select}
            follow={follow}
            tags={names}
            saved={JSON.stringify(selection) === JSON.stringify(saved)}
            onSave={() => remember(selection)}
          />
          <div className="line">
            {visible && (
              <p>
                保存グラフ {result?.total} 件 · 日本時間 · 欠測期間は集計対象外
              </p>
            )}
            {result?.hasStream && (
              <label className="bi-toggle">
                <input
                  type="checkbox"
                  checked={include}
                  onChange={(e) => {
                    move(0);
                    setInclude(e.target.checked);
                  }}
                />
                今日の速報を含む（暫定値）
              </label>
            )}
          </div>
          {loading && !readError && <p>読み込み中…</p>}
          {visible?.length === 0 && (
            <p>この条件に合う保存グラフはありません。</p>
          )}
          <div className="bi-grid">
            {visible?.map((c) => {
              const d = c.definition;
              return (
                <article
                  key={c.id}
                  className={
                    d.source === "series"
                      ? "bi-comparison"
                      : d.chart === "number"
                        ? "kpi"
                        : ""
                  }
                >
                  <small>
                    {[d.board, ...c.tags].join(" / ")} ·{" "}
                    {d.source === "series"
                      ? d.series.length +
                        " 系列 · " +
                        intervals[d.interval] +
                        "ごと"
                      : "sql" in d
                        ? d.source === "d1"
                          ? "D1 投稿実績"
                          : "BigQuery"
                        : sources[d.source].label + " · " + d.days + " 日間"}
                  </small>
                  <h2>{d.title}</h2>
                  {d.source === "stream" &&
                  (c.result === null ||
                    (c.through !== null && !c.through.startsWith(today))) ? (
                    <p>本日のデータ待ち</p>
                  ) : (
                    c.result && <ResultPlot result={c.result} definition={d} />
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
                            open(
                              { ...d, title: d.title + " のコピー" },
                              undefined,
                              c.tags,
                            )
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
                                reload();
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
          {result && result.total > pageSize && (
            <div
              className="bi-tools"
              role="group"
              aria-label="保存グラフのページ"
            >
              <button
                disabled={loading || offset === 0}
                onClick={() => move(offset - pageSize)}
              >
                前のページ
              </button>
              <span>
                {offset + 1} 〜 {Math.min(offset + pageSize, result.total)} /{" "}
                {result.total} 件
              </span>
              <button
                disabled={loading || offset + pageSize >= result.total}
                onClick={() => move(offset + pageSize)}
              >
                次のページ
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
