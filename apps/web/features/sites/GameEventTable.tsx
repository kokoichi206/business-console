import { useId, useLayoutEffect, useRef, useState } from "react";
import { z } from "zod";
import type {
  GameInterval,
  GameIntervalReport,
  PageRow,
} from "@business-console/contracts/site-events";
import { Choice } from "../../components/Choice.tsx";
import { formatCount } from "../../formatCount.ts";
import { compareRows, type Periods, type TableRow } from "./compareRows.ts";
import { eventColumns, rankPaths, type EventColumn } from "./weeklyGames.ts";
import { GameTrendPanel } from "./GameTrends.tsx";
import "./weeklyGames.css";

function EventValue({
  comparable,
  pair,
  metric,
  previousLabel,
}: {
  previousLabel: string;
  comparable: boolean;
  pair: Periods | undefined;
  metric: 2 | 3;
}) {
  const now = pair?.recent?.[metric],
    before = pair?.previous?.[metric];
  const delta =
    comparable && now !== undefined && before !== undefined
      ? now - before
      : undefined;
  return (
    <td>
      <b>{now === undefined ? "—" : formatCount(now)}</b>
      {pair?.recent?.[5] && metric === 2 && (
        <small>1 分最多 {formatCount(pair.recent[3])} 人</small>
      )}
      {pair?.recent?.[5] && metric === 3 && <small>1 分最多</small>}
      <small>
        {previousLabel} {before === undefined ? "—" : formatCount(before)}
        {before !== undefined &&
          metric === 3 &&
          (pair?.previous?.[5]
            ? "（1 分最多）"
            : pair?.recent?.[5] && "（区間全体）")}
        {delta !== undefined && (
          <span>
            （{delta > 0 ? "+" : ""}
            {formatCount(delta)}）
          </span>
        )}
      </small>
    </td>
  );
}

function PathDetail({
  comparable,
  previousLabel,
  comparisonSuffix,
  path,
  events,
  columns,
  close,
}: {
  comparisonSuffix: string;
  previousLabel: string;
  path: string;
  comparable: boolean;
  events: Map<string, Periods>;
  columns: EventColumn[];
  close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    dialog.current?.showModal();
  }, []);
  return (
    <dialog
      className="weekly-detail"
      ref={dialog}
      aria-labelledby="path-name"
      onClose={close}
    >
      <div className="line">
        <h3 id="path-name">{path}</h3>
        <button onClick={() => dialog.current?.close()}>閉じる</button>
      </div>
      {events.size === 0 ? (
        <p>この期間の記録はありません。</p>
      ) : (
        <table aria-label={"イベント別の" + comparisonSuffix}>
          <thead>
            <tr>
              <th scope="col">イベント</th>
              <th scope="col">回数</th>
              <th scope="col">人数</th>
            </tr>
          </thead>
          <tbody>
            {columns
              .filter((c) => events.has(c.name))
              .map(({ name, label }) => (
                <tr key={name}>
                  <th scope="row" title={name}>
                    {label}
                  </th>
                  <EventValue
                    comparable={comparable}
                    previousLabel={previousLabel}
                    pair={events.get(name)}
                    metric={2}
                  />
                  <EventValue
                    comparable={comparable}
                    previousLabel={previousLabel}
                    pair={events.get(name)}
                    metric={3}
                  />
                </tr>
              ))}
          </tbody>
        </table>
      )}
    </dialog>
  );
}

export type EventOrder = {
  requested: string | null;
  ascending: boolean;
  select: (name: string, ascending: boolean) => void;
};

export function GameEventTable({
  rows: regular,
  live,
  end,
  interval,
  observedMinutes,
  requested,
  ascending,
  select,
}: EventOrder & {
  rows: PageRow[];
  live?: GameIntervalReport["live"];
  end: number;
  interval: GameInterval | "week";
  observedMinutes?: number | undefined;
}) {
  const rows: TableRow[] = [...regular];
  const width = observedMinutes ?? (interval === "60" ? 60 : 30);
  const comparable =
    !live ||
    (live.recent.covered === width && live.previous?.covered === width);
  for (const side of ["recent", "previous"] as const) {
    for (const { path, views, peak } of live?.[side]?.pages ?? [])
      rows.push([path, "page_view", views, peak, side, "live"]);
  }
  const previousLabel =
    interval === "week" ? "前週" : interval === "1440" ? "前日" : "前区間";
  const comparison = {
    week: "週間比較",
    "30": "30 分比較",
    "60": "1 時間比較",
    "1440": "日別比較",
  }[interval];
  const comparisonSuffix =
    interval === "week" || interval === "1440" ? comparison : " " + comparison;
  const [unit, setUnit] = useState("count");
  const [showColumns, setShowColumns] = useState(false);
  const [hidden, setHidden] = useState<string[]>([]);
  const [pins, setPins] = useState(() => {
    const stored = localStorage.getItem("games.pinnedPaths");
    return stored === null ? [] : z.array(z.string()).parse(JSON.parse(stored));
  });
  const [collapsed, setCollapsed] = useState(false);
  const [detail, setDetail] = useState<string>();
  const trendRegion = useRef<HTMLDivElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const pinPrefix = useId();
  const focusPath = useRef<string>(undefined);
  const names = new Set(rows.map((r) => r[1]));
  if (live)
    for (const name of ["page_view", "level_start", "level_end", "share"])
      names.add(name);
  const columns = eventColumns([...names].sort());
  const preferred = requested ?? (live ? "page_view" : "level_start");
  const current = columns.find((c) => c.name === preferred) ?? columns[0];
  useLayoutEffect(() => {
    scroll.current?.scrollTo(0, 0);
  }, [current?.name, ascending, unit]);

  useLayoutEffect(() => {
    const container = scroll.current;
    const pinnedRows = container?.querySelector("tbody");
    if (!container || !pinnedRows) return;
    const observer = new ResizeObserver(() => {
      container.style.setProperty(
        "--pinned-height",
        pinnedRows.offsetHeight + "px",
      );
      container.style.setProperty(
        "--viewport-height",
        container.clientHeight + "px",
      );
    });
    observer.observe(container);
    observer.observe(pinnedRows);
    return () => observer.disconnect();
  }, [Boolean(current) && rows.length > 0]);

  useLayoutEffect(() => {
    if (focusPath.current) {
      document.getElementById(pinPrefix + focusPath.current)?.focus();
      focusPath.current = undefined;
    }
  }, [pins, pinPrefix]);

  if (!current) return <p>期間内の記録はありません。</p>;
  if (live && !rows.length)
    return (
      <p>
        この時間帯の速報はまだありません。「未確定値を含む」をオフにすると、通常集計が届いた区間を確認できます。
      </p>
    );
  const groups = [...Map.groupBy(columns, (c) => c.group)];
  const visible = [
    current,
    ...columns.filter((c) => c !== current && !hidden.includes(c.group)),
  ];
  const paths = compareRows(rows);
  for (const path of pins) if (!paths.has(path)) paths.set(path, new Map());
  const metric = unit === "count" ? 2 : 3;
  const { fixed, rest } = rankPaths(
    paths,
    current.name,
    metric,
    ascending,
    pins,
  );
  const events = detail && paths.get(detail);
  function renderRows(list: typeof fixed, pinned: boolean) {
    return list.map(({ path, events, rank }) => (
      <tr key={path}>
        <th scope="row">
          <div className="weekly-path">
            <button
              id={pinPrefix + path}
              aria-label={path + (pinned ? " の固定を解除" : " を固定")}
              data-pinned={pinned}
              onClick={() => {
                focusPath.current = path;
                const next = pinned
                  ? pins.filter((p) => p !== path)
                  : [...pins, path];
                localStorage.setItem("games.pinnedPaths", JSON.stringify(next));
                setPins(next);
                setCollapsed(false);
              }}
            >
              {pinned ? "解除" : "固定"}
            </button>
            <button
              aria-haspopup="dialog"
              title={path}
              onClick={() => setDetail(path)}
            >
              <span>{path}</span>
              <small>{rank === undefined ? "順位なし" : rank + " 位"}</small>
            </button>
          </div>
        </th>
        {visible.map(({ name }) => (
          <EventValue
            comparable={comparable}
            previousLabel={previousLabel}
            key={name}
            pair={events.get(name)}
            metric={metric}
          />
        ))}
      </tr>
    ));
  }
  return (
    <div className="weekly-games">
      {current.name !== preferred && (
        <p role="status">
          期間内に「{requested ?? "開始"}」の記録がありません。「{current.label}
          」で並べています。
        </p>
      )}
      <div className="weekly-controls">
        <Choice
          name={comparison + "の単位"}
          choices={[
            ["count", "回数"],
            ["users", live ? "人数（1 分最多）" : "人数"],
          ]}
          value={unit}
          onChange={setUnit}
        />
        {columns.length > 1 && (
          <button
            aria-expanded={showColumns}
            onClick={() => setShowColumns(!showColumns)}
          >
            表示列{hidden.length > 0 ? "（一部非表示）" : ""}
          </button>
        )}
        {fixed.length > 0 && (
          <button
            onClick={() => {
              trendRegion.current?.focus({ preventScroll: true });
              trendRegion.current?.scrollIntoView({ block: "start" });
            }}
          >
            推移を見る
          </button>
        )}
        {fixed.length > 0 && (
          <button
            className="toggle-pins"
            aria-expanded={!collapsed}
            onClick={() => setCollapsed(!collapsed)}
          >
            固定 {fixed.length} 行を{collapsed ? "表示" : "折りたたむ"}
          </button>
        )}
      </div>
      {columns.length > 1 && showColumns && (
        <div role="group" aria-label="表示する列" className="weekly-groups">
          {groups.map(([group, items]) => {
            if (items.length === 1 && items[0] === current) return null;
            const show = !hidden.includes(group);
            return (
              <button
                key={group}
                aria-pressed={show}
                onClick={() =>
                  setHidden(
                    show
                      ? [...hidden, group]
                      : hidden.filter((g) => g !== group),
                  )
                }
              >
                <span aria-hidden="true">{show ? "−" : "+"}</span>
                {group === current.group ? group + "（先頭列以外）" : group}
              </button>
            );
          })}
        </div>
      )}
      <div
        ref={scroll}
        onFocus={({ target }) => {
          if (target.matches("button:focus-visible"))
            target.scrollIntoView({ block: "nearest", inline: "nearest" });
        }}
        className="weekly-scroll"
        tabIndex={0}
        role="region"
        aria-label={comparison + "のスクロール領域"}
      >
        <table aria-label={"パス別の" + comparisonSuffix}>
          <thead>
            <tr>
              <th scope="col">
                パス<small>固定して推移を見る</small>
              </th>
              {visible.map(({ name, label, group }, i) => (
                <th
                  key={name}
                  scope="col"
                  title={name}
                  aria-sort={
                    i === 0
                      ? ascending
                        ? "ascending"
                        : "descending"
                      : undefined
                  }
                >
                  <button
                    type="button"
                    aria-description="直近値で並べ替え"
                    onClick={() => select(name, i === 0 && !ascending)}
                  >
                    <small>{group}</small>
                    {label}{" "}
                    <span aria-hidden="true">
                      {i === 0 ? (ascending ? "↑" : "↓") : "↕"}
                    </span>
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="weekly-pinned" hidden={collapsed}>
            {renderRows(fixed, true)}
          </tbody>
          <tbody>{renderRows(rest, false)}</tbody>
        </table>
      </div>
      <p>
        {live
          ? "「—」は未報告です。取得元が違う場合や未取得の時間がある場合は増減を表示しません。"
          : "「—」は集計行なし。人数は期間内にそのパスでイベントを起こしたユーザー数です。"}
      </p>
      {fixed.length > 0 ? (
        <div
          role="region"
          tabIndex={-1}
          className="game-trends"
          aria-label="固定したゲームの推移"
          ref={trendRegion}
        >
          {live && metric === 3 ? (
            <p>
              速報の最大人数は通常集計の人数と比較できません。「回数」で推移を確認できます。
            </p>
          ) : (
            <GameTrendPanel
              key={JSON.stringify([
                interval,
                end,
                current.name,
                observedMinutes,
              ])}
              comparable={comparable}
              interval={interval}
              observedMinutes={observedMinutes}
              end={end}
              label={current.label}
              event={current.name}
              metric={metric}
              pinned={fixed.map(({ path, events }) => ({
                path,
                pair: events.get(current.name),
              }))}
            />
          )}
        </div>
      ) : (
        <small>
          行を固定すると、選んだイベントの推移を表の下に表示します。
        </small>
      )}
      {detail && events && (
        <PathDetail
          comparable={comparable}
          comparisonSuffix={comparisonSuffix}
          previousLabel={previousLabel}
          path={detail}
          events={events}
          columns={columns}
          close={() => setDetail(undefined)}
        />
      )}
    </div>
  );
}
