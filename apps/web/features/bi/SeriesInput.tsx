import { useState } from "react";
import {
  intervals,
  seriesDefinition,
  seriesItem,
  type SeriesDefinition,
  type SeriesItem,
} from "@business-console/contracts/bi";
import { SqlInput } from "./SqlInput.tsx";
import { comparison, html, impressions } from "./examples.ts";

export function SeriesInput({
  draft,
  change,
  execute,
}: {
  draft: SeriesDefinition;
  change: (d: SeriesDefinition) => void;
  execute: () => void;
}) {
  const [index, select] = useState(0);
  const { series } = draft;
  const active = series[index];
  if (!active) return null;
  function update(item: SeriesItem) {
    change({ ...draft, series: series.with(index, item) });
  }
  return (
    <>
      <div className="bi-series-heading">
        <label>
          集計間隔
          <select
            value={draft.interval}
            onChange={(e) =>
              change({
                ...draft,
                interval: seriesDefinition.shape.interval.parse(
                  Number(e.target.value),
                ),
              })
            }
          >
            {Object.entries(intervals).map(([value, name]) => (
              <option key={value} value={value}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <button
          onClick={() => {
            if (
              series.some((s) => s.sql.trim()) &&
              !confirm("全系列を 1 時間ごとの集計例に置き換えますか？")
            )
              return;
            select(0);
            change({ ...draft, interval: 60, series: comparison });
          }}
        >
          X・GA4・Cloudflare の例を挿入
        </button>
      </div>
      <p>
        各 SQL で同じ間隔に集計します。最大 720 区間。例は今日を含む 3
        日間の接続先全体の値で、X
        は観測間の増分です。タブの選択で集計対象は変わりません。
      </p>
      <div className="bi-series-list" role="group" aria-label="編集する系列">
        {series.map((s, i) => (
          <button key={i} aria-pressed={index === i} onClick={() => select(i)}>
            <i className={"bi-color-" + i} />
            {s.name || "系列 " + (i + 1)}
          </button>
        ))}
        {series.length < 4 && (
          <button
            onClick={() => {
              select(series.length);
              change({
                ...draft,
                series: [
                  ...series,
                  {
                    source: "bigquery",
                    name: "系列 " + (series.length + 1),
                    sql: "",
                    axis: "left",
                  },
                ],
              });
            }}
          >
            ＋ 系列を追加
          </button>
        )}
      </div>
      <div className="bi-series-fields">
        <label>
          系列名
          <input
            maxLength={60}
            value={active.name}
            onChange={(e) => update({ ...active, name: e.target.value })}
          />
        </label>
        <label>
          データソース
          <select
            value={active.source}
            onChange={(e) =>
              update({
                ...active,
                source: seriesItem.shape.source.parse(e.target.value),
              })
            }
          >
            <option value="bigquery">BigQuery</option>
            <option value="d1">D1 投稿実績</option>
          </select>
        </label>
        <label>
          縦軸
          <select
            value={active.axis}
            onChange={(e) =>
              update({
                ...active,
                axis: seriesItem.shape.axis.parse(e.target.value),
              })
            }
          >
            <option value="left">左軸</option>
            <option value="right">右軸</option>
          </select>
        </label>
      </div>
      <SqlInput
        draft={active}
        change={update}
        execute={execute}
        seriesExample={active.source === "d1" ? impressions : html}
      />
      {series.length > 2 && (
        <button
          className="bi-remove-series"
          onClick={() => {
            if (active.sql.trim() && !confirm("この系列を外しますか？")) return;
            select(Math.max(0, index - 1));
            change({ ...draft, series: series.filter((_, i) => i !== index) });
          }}
        >
          この系列を外す
        </button>
      )}
    </>
  );
}
