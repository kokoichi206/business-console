import { useId, useLayoutEffect, useRef, useState } from "react";
import type { PageRow } from "@business-console/contracts/site-events";
import { Choice } from "../../components/Choice.tsx";
import { formatCount } from "../../formatCount.ts";
import { compareRows, type Periods } from "./compareRows.ts";
import { eventColumns, rankPaths, type EventColumn } from "./weeklyGames.ts";
import "./weeklyGames.css";

function WeekValue({
  pair,
  metric,
}: {
  pair: Periods | undefined;
  metric: 2 | 3;
}) {
  const now = pair?.recent?.[metric],
    before = pair?.previous?.[metric];
  const delta =
    now !== undefined && before !== undefined ? now - before : undefined;
  return (
    <td>
      <b>{now === undefined ? "—" : formatCount(now)}</b>
      <small>
        前週 {before === undefined ? "—" : formatCount(before)}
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
  path,
  events,
  columns,
  close,
}: {
  path: string;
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
      <table aria-label="イベント別の週間比較">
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
                <WeekValue pair={events.get(name)} metric={2} />
                <WeekValue pair={events.get(name)} metric={3} />
              </tr>
            ))}
        </tbody>
      </table>
    </dialog>
  );
}

export function WeeklyGameTable({
  rows,
  requested,
  select,
}: {
  rows: PageRow[];
  requested: string | null;
  select: (name: string) => void;
}) {
  const [unit, setUnit] = useState("count");
  const [ascendingEvent, setAscendingEvent] = useState<string>();
  const [hidden, setHidden] = useState<string[]>([]);
  const [pins, setPins] = useState<string[]>([]);
  const [collapsed, setCollapsed] = useState(false);
  const [detail, setDetail] = useState<string>();
  const scroll = useRef<HTMLDivElement>(null);
  const pinPrefix = useId();
  const focusPath = useRef<string>(undefined);
  const columns = eventColumns([...new Set(rows.map((r) => r[1]))].sort());
  const preferred = requested ?? "level_start";
  const current = columns.find((c) => c.name === preferred) ?? columns[0];
  useLayoutEffect(() => {
    scroll.current?.scrollTo(0, 0);
  }, [current?.name, ascendingEvent, unit]);

  useLayoutEffect(() => {
    const container = scroll.current;
    const pinnedRows = container?.querySelector("tbody");
    if (!container || !pinnedRows) return;
    // 固定行が表より高くても末尾までスクロールできるようにする。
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
  }, [Boolean(current)]);

  useLayoutEffect(() => {
    if (focusPath.current) {
      document.getElementById(pinPrefix + focusPath.current)?.focus();
      focusPath.current = undefined;
    }
  }, [pins, pinPrefix]);

  if (!current) return <p>期間内の記録はありません。</p>;
  const ascending = current.name === ascendingEvent;
  const groups = [...Map.groupBy(columns, (c) => c.group)];
  const visible = [
    current,
    ...columns.filter((c) => c !== current && !hidden.includes(c.group)),
  ];
  const paths = compareRows(rows);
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
                setPins(
                  pinned ? pins.filter((p) => p !== path) : [...pins, path],
                );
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
          <WeekValue key={name} pair={events.get(name)} metric={metric} />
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
          name="週間比較の単位"
          choices={[
            ["count", "回数"],
            ["users", "人数"],
          ]}
          value={unit}
          onChange={setUnit}
        />
        <select
          aria-label="先頭に表示するイベント"
          value={current.name}
          onChange={(e) => {
            setAscendingEvent(undefined);
            select(e.target.value);
          }}
        >
          {groups.map(([group, items]) => (
            <optgroup key={group} label={group}>
              {items.map(({ name, label }) => (
                <option key={name} value={name}>
                  {label}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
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
      </div>
      <div className="line weekly-order">
        <span role="status">
          「{current.label}」の{metric === 2 ? "回数" : "人数"}を
          {ascending ? "昇順" : "降順"}で表示
        </span>
        {fixed.length > 0 && (
          <button
            aria-expanded={!collapsed}
            onClick={() => setCollapsed(!collapsed)}
          >
            固定 {fixed.length} 行を{collapsed ? "表示" : "折りたたむ"}
          </button>
        )}
      </div>
      <div
        ref={scroll}
        onFocus={({ target }) => {
          if (target.matches("button:focus-visible"))
            target.scrollIntoView({ block: "nearest", inline: "nearest" });
        }}
        className="weekly-scroll"
        tabIndex={0}
        role="region"
        aria-label="週間比較のスクロール領域"
      >
        <table aria-label="パス別の週間比較">
          <thead>
            <tr>
              <th scope="col">
                固定・パス<small>全体順位</small>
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
                    onClick={() => {
                      setAscendingEvent(
                        i === 0 && !ascending ? name : undefined,
                      );
                      select(name);
                    }}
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
        直近の値の下に前週の値と増減を表示します。「—」は集計行なしです。選択中の列は常に表示します。パスを開くと回数と人数を確認できます。人数は各週のパス・イベントごとのユーザー数です。
      </p>
      {detail && events && (
        <PathDetail
          path={detail}
          events={events}
          columns={columns}
          close={() => setDetail(undefined)}
        />
      )}
    </div>
  );
}
