import { formatCount } from "../../formatCount.ts";
import { StartTrend } from "./StartTrend.tsx";
import { type compare } from "./compare.ts";
import { SortHeader } from "../../components/SortHeader.tsx";
import { Choice } from "../../components/Choice.tsx";
import { Fragment, useSyncExternalStore, type ReactNode } from "react";
import { jst } from "@business-console/contracts/time";
type Game = ReturnType<typeof compare>[number];
const time = (t: Date) => jst(t).format("MM-DD HH:mm");
const mobile = matchMedia("(max-width: 800px)");
function subscribe(listener: () => void) {
  mobile.addEventListener("change", listener);
  return () => mobile.removeEventListener("change", listener);
}
const isMobile = () => mobile.matches;

const delta = (g: Game) =>
  !g.unreported && g.total != null && g.previous != null
    ? g.total - g.previous
    : null;
const totalColumn = {
  id: "total",
  label: "開始回数",
  read: (g: Game) => (g.unreported ? undefined : g.total),
};
const chevron = (
  <svg
    aria-hidden="true"
    width="14"
    height="14"
    viewBox="0 0 16 16"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.6"
  >
    <path d="m6 3 5 5-5 5" />
  </svg>
);
const columns = [
  { id: "path", label: "ゲーム", read: (g: Game) => g.path },
  totalColumn,
  { id: "change", label: "増減", read: delta },
  { id: "launched", label: "対象期間", read: (g: Game) => g.launched },
];
export function GameComparison({
  list,
  selected,
  initial,
  hours,
  query,
  filter,
  children,
}: {
  list: Game[];
  selected: Game;
  initial: boolean;
  hours: number;
  query: URLSearchParams;
  filter: (key: string, value: string) => void;
  children: ReactNode;
}) {
  const compact = useSyncExternalStore(subscribe, isMobile);
  const hasLaunch = list.some((g) => g.launched != null);
  const allDays = initial && !hasLaunch;
  const visible = columns.filter(
    (c) =>
      c.id === "path" ||
      c.id === "total" ||
      (!allDays && c.id === (initial ? "launched" : "change")),
  );
  const sort = query.get("sort");
  const column =
    visible.find((c) => c.id === sort?.replace(/^-/, "")) ?? totalColumn;

  const asc = sort === column.id;
  const sorted = [...list].sort((a, b) => {
    const x = column.read(a),
      y = column.read(b);
    if (x == null || y == null) return Number(x == null) - Number(y == null);
    return (asc ? 1 : -1) * (x < y ? -1 : x > y ? 1 : 0);
  });
  const period = list.find((g) => g.total != null);
  const details = (
    <div className="game-detail" id="game-detail" key={selected.path}>
      <h3 aria-live="polite">{selected.path}</h3>
      {selected.total === undefined ? (
        <p>{selected.reason}</p>
      ) : (
        <>
          {initial && (
            <small>
              {selected.daily
                ? jst(selected.start).format("MM-DD") +
                  "〜" +
                  jst(selected.stop).subtract(1, "day").format("MM-DD")
                : time(selected.start) + "〜" + time(selected.stop)}
            </small>
          )}
          <StartTrend
            provisionalFrom={selected.provisionalFrom}
            comparisonEnd={selected.stop}
            daily={selected.daily}
            bins={selected.bins}
            start={selected.start}
          />
          {selected.sources.length > 0 && (
            <>
              <h4>流入経路</h4>
              {selected.sources.map(([source, count]) => (
                <div className="line" key={source}>
                  <span>{source}</span>
                  <b>{formatCount(count)} 回</b>
                </div>
              ))}
            </>
          )}
        </>
      )}
      <details>
        <summary>
          公開日時{selected.launched != null ? "を変更" : "を登録"}
        </summary>
        {children}
      </details>
    </div>
  );
  return (
    <>
      <div className="comparison-tools">
        <Choice
          name="比較方法"
          choices={[
            ["recent", "直近"],
            ["launch", hasLaunch ? "公開後" : "全期間"],
          ]}
          value={initial ? "launch" : "recent"}
          onChange={(v) => filter("period", v)}
        />
        {!allDays && (
          <Choice
            name="比較時間"
            choices={[3, 6, 24].map((n) => [String(n), n + " 時間"])}
            value={String(hours)}
            onChange={(v) => filter("window", v)}
          />
        )}
        {!initial && period?.total != null && (
          <small>
            比較対象 {time(period.start)}〜{time(period.stop)}（日本時間）
          </small>
        )}
      </div>
      <div className="game-layout">
        <table className="game-table" aria-label="ゲーム別の開始回数">
          <thead>
            <tr>
              {visible.map((c) => (
                <SortHeader
                  key={c.id}
                  label={c.label}
                  active={c === column}
                  asc={asc}
                  title={
                    c.id === "change" ? "直前の同じ長さの期間との差" : undefined
                  }
                  onClick={() =>
                    filter(
                      "sort",
                      (c === column ? asc : c.id !== "path")
                        ? "-" + c.id
                        : c.id,
                    )
                  }
                />
              ))}
            </tr>
          </thead>
          <tbody>
            {sorted.map((g) => {
              const active = g === selected,
                change = delta(g);
              return (
                <Fragment key={g.path}>
                  <tr
                    className="game-entry"
                    data-selected={active}
                    onClick={(event) => {
                      const row = event.currentTarget;
                      filter("path", g.path);
                      if (compact)
                        requestAnimationFrame(() =>
                          row.scrollIntoView({ block: "start" }),
                        );
                    }}
                  >
                    <th scope="row">
                      <button
                        aria-pressed={active}
                        aria-controls="game-detail"
                        aria-label={g.path + " の詳細"}
                      >
                        {g.path}
                      </button>
                    </th>
                    <td>
                      {g.total == null ? (
                        <small>{g.reason}</small>
                      ) : g.unreported ? (
                        <small>未報告</small>
                      ) : (
                        <>
                          <b>{formatCount(g.total)}</b>
                          {g.partialLaunch && <small>公開後のみ</small>}
                        </>
                      )}
                      {allDays && chevron}
                    </td>
                    {!allDays && (
                      <td>
                        {initial
                          ? g.launched != null
                            ? time(g.launched) + "〜"
                            : "全期間"
                          : change == null
                            ? "—"
                            : (change > 0 ? "+" : "") + formatCount(change)}
                        {chevron}
                      </td>
                    )}
                  </tr>
                  {compact && active && (
                    <tr>
                      <td colSpan={visible.length}>{details}</td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
        {!compact && details}
      </div>
    </>
  );
}
