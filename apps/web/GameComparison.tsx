import { type compare } from "./features/games/compare.ts";
import { SortHeader } from "./SortHeader.tsx";
import { Choice } from "./Choice.tsx";
import { Fragment, useSyncExternalStore, type ReactNode } from "react";
import { day, hour, jst } from "@business-console/contracts/analytics";
type Game = ReturnType<typeof compare>[number];
const format = (n: number) => n.toLocaleString("ja-JP");
const time = (t: number) => jst(t).slice(5).replace("T", " ");
const mobile = matchMedia("(max-width: 800px)");
function subscribe(listener: () => void) {
  mobile.addEventListener("change", listener);
  return () => mobile.removeEventListener("change", listener);
}
const isMobile = () => mobile.matches;

function Trend({
  bins,
  start,
  daily,
}: {
  bins: (number | null)[];
  start: number;
  daily: boolean;
}) {
  const max = Math.max(2, ...bins.filter((n) => n !== null));
  const step = 10 ** Math.floor(Math.log10(max / 2));
  const ceiling = Math.ceil(max / (2 * step)) * 2 * step;
  const points = bins.map((n, i) => ({
    n,
    x: bins.length === 1 ? 197 : 49 + (i * 296) / (bins.length - 1),
    y: 147 - (115 * (n ?? 0)) / ceiling,
    label: daily
      ? jst(start + i * day)
          .slice(5, 10)
          .replace("-", "/")
      : jst(start + i * hour).slice(11),
  }));
  return (
    <figure className="trend">
      <figcaption>
        {daily ? "日別の開始回数" : "1 時間ごとの開始回数"}
      </figcaption>
      <svg
        viewBox="0 0 374 185"
        role="img"
        aria-label={
          "開始回数の推移。" +
          points
            .map(
              (p) =>
                p.label +
                (p.n === null ? " は欠測" : " に " + format(p.n) + " 回"),
            )
            .join("、")
        }
      >
        {[0, 1, 2].map((i) => (
          <g key={i}>
            <line
              x1="43"
              x2="355"
              y1={147 - 57.5 * i}
              y2={147 - 57.5 * i}
              stroke="var(--line)"
            />
            <text x="35" y={151 - 57.5 * i} textAnchor="end">
              {format((i * ceiling) / 2)}
            </text>
          </g>
        ))}
        <path
          d={points
            .map((p, i) =>
              p.n === null
                ? ""
                : (points[i - 1]?.n == null ? "M" : "L") + p.x + "," + p.y,
            )
            .join(" ")}
          stroke="currentColor"
          strokeWidth="2"
          fill="none"
        />
        {points.map(({ x, y, n, label }, i) =>
          n === null ? (
            <text key={i} x={x} y="151">
              —<title>{label} 欠測</title>
            </text>
          ) : (
            <g key={i}>
              <rect
                x={x - 3}
                y={y - 3}
                width="6"
                height="6"
                fill="currentColor"
              />
              {bins.length <= 6 && (
                <text className="point-count" x={x} y={y - 11}>
                  {format(n)}
                </text>
              )}
              {(bins.length <= 6 ||
                (i % 5 === 0 && i < bins.length - 4) ||
                i === bins.length - 1) && (
                <text x={x} y="171">
                  {label}
                </text>
              )}
              <rect x={x - 6} y="0" width="12" height="154" fill="transparent">
                <title>
                  {label}　{format(n)} 回
                </title>
              </rect>
            </g>
          ),
        )}
      </svg>
    </figure>
  );
}

const delta = (g: Game) =>
  g.total != null && g.previous != null ? g.total - g.previous : null;
const totalColumn = {
  id: "total",
  label: "開始回数",
  read: (g: Game) => g.total,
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
                ? time(selected.start).slice(0, 5) +
                  "〜" +
                  time(selected.stop - day).slice(0, 5)
                : time(selected.start) + "〜" + time(selected.stop)}
            </small>
          )}
          <Trend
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
                  <b>{format(count)} 回</b>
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
            {time(period.start)}〜{time(period.stop)}（日本時間）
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
                      ) : (
                        <b>{format(g.total)}</b>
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
                            : (change > 0 ? "+" : "") + format(change)}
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
