import { memo, useState } from "react";
import type { SeriesItem, Timeline } from "@business-console/contracts/bi";

const valueText = (v: number | null | undefined) =>
  v == null ? "—" : v.toLocaleString("ja-JP");
const tick = Intl.NumberFormat("ja-JP", {
  notation: "compact",
  maximumSignificantDigits: 3,
});
type SeriesProps = { series: SeriesItem[]; rows: Timeline["rows"] };
export function SeriesPlot({ series, rows }: SeriesProps) {
  const [position, setPosition] = useState<number>();
  const focus = Math.min(position ?? rows.length - 1, rows.length - 1);
  const point = rows[focus];
  if (!point) return <p>該当データなし</p>;
  function scale(axis: SeriesItem["axis"]) {
    const values = series.flatMap((s, i) =>
      s.axis === axis ? rows.map((r) => r.values[i] ?? 0) : [],
    );
    const min = Math.min(0, ...values),
      max = Math.max(0, ...values);
    return {
      min,
      max,
      y: (v: number) => 196 - (172 * (v - min)) / (max - min || 1),
    };
  }
  const scales = { left: scale("left"), right: scale("right") };
  const x = (i: number) =>
    rows.length === 1 ? 300 : 68 + (464 * i) / (rows.length - 1);
  return (
    <div className="bi-series-plot">
      <div className="bi-legend">
        {series.map((s, i) => (
          <div key={i}>
            <i className={"bi-color-" + i} />
            <span>
              {s.name} <small>{s.axis === "left" ? "左軸" : "右軸"}</small>
            </span>
            <b>{valueText(point.values[i])}</b>
          </div>
        ))}
      </div>
      <svg
        viewBox="0 0 600 226"
        role="img"
        aria-label="系列ごとの時系列の推移"
        onPointerMove={(event) => {
          const box = event.currentTarget.getBoundingClientRect();
          const ratio =
            (((event.clientX - box.left) * 600) / box.width - 68) / 464;
          setPosition(
            Math.round(Math.max(0, Math.min(1, ratio)) * (rows.length - 1)),
          );
        }}
      >
        {[0, 1, 2, 3, 4].map((i) => (
          <path
            key={i}
            d={"M68 " + (196 - 43 * i) + "h464"}
            stroke="var(--line)"
          />
        ))}
        {(["left", "right"] as const).map((axis) => {
          if (!series.some((s) => s.axis === axis)) return null;
          const { min, max } = scales[axis];
          return (
            <g key={axis}>
              {(min === max ? [0] : [0, 1, 2, 3, 4]).map((i) => (
                <text
                  key={i}
                  x={axis === "left" ? 59 : 541}
                  textAnchor={axis === "left" ? "end" : "start"}
                  y={201 - 43 * i}
                >
                  {tick.format(min + ((max - min) * i) / 4)}
                </text>
              ))}
            </g>
          );
        })}
        <path
          d={"M" + x(focus) + " 18V196"}
          stroke="var(--hint)"
          strokeDasharray="3 3"
        />
        {series.map((s, i) => {
          const { y } = scales[s.axis];
          const path = rows
            .map(({ values }, j) => {
              const v = values[i];
              return v == null
                ? ""
                : (rows[j - 1]?.values[i] == null ? "M" : "L") +
                    x(j) +
                    " " +
                    y(v);
            })
            .join(" ");
          return (
            <g key={i} className={"bi-color-" + i}>
              <path
                stroke="currentColor"
                fill="none"
                strokeWidth={2.5}
                strokeLinejoin="round"
                d={path}
              />
              {rows.map(({ values }, j) => {
                const v = values[i];
                if (
                  v == null ||
                  (j !== focus &&
                    (rows[j - 1]?.values[i] != null ||
                      rows[j + 1]?.values[i] != null))
                )
                  return null;
                return (
                  <circle
                    key={j}
                    cx={x(j)}
                    cy={y(v)}
                    r={j === focus ? 5 : 3}
                    fill="currentColor"
                  />
                );
              })}
            </g>
          );
        })}
        <text x="68" y="220">
          {rows[0]?.label.slice(5)}
        </text>
        {rows.length > 1 && (
          <text x="532" y="220" textAnchor="end">
            {rows.at(-1)?.label.slice(5)}
          </text>
        )}
      </svg>
      <div className="bi-inspect">
        <b>{point.label} JST</b>
        {rows.length > 1 && (
          <input
            type="range"
            aria-label="比較する日時"
            aria-valuetext={point.label}
            min={0}
            max={rows.length - 1}
            value={focus}
            onChange={(e) => setPosition(Number(e.target.value))}
          />
        )}
      </div>
      <SeriesTable series={series} rows={rows} />
    </div>
  );
}

const SeriesTable = memo(function SeriesTable({ series, rows }: SeriesProps) {
  const [open, expand] = useState(false);
  return (
    <details onToggle={(e) => expand(e.currentTarget.open)}>
      <summary>集計値を見る</summary>
      {open && (
        <div className="bi-scroll">
          <table>
            <thead>
              <tr>
                <th scope="col">日本時間</th>
                {series.map((s, i) => (
                  <th scope="col" key={i}>
                    {s.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.label}>
                  <th scope="row">{r.label}</th>
                  {r.values.map((v, i) => (
                    <td key={i}>{valueText(v)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </details>
  );
});
