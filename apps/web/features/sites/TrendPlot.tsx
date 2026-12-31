import type { PointerEvent } from "react";
import { formatCount } from "../../formatCount.ts";
import "./gameTrends.css";
export function TrendPlot({
  values,
  ceiling,
  cursor,
  setCursor,
  tick,
  description,
}: {
  values: (number | undefined)[];
  ceiling: number;
  cursor: number;
  setCursor: (i: number) => void;
  tick: (i: number) => string;
  description: string;
}) {
  const length = values.length;
  const x = (i: number) => (1000 * i) / (length - 1);
  const y = (value: number) => 100 - (100 * value) / ceiling;
  function selectPoint(e: PointerEvent<SVGSVGElement>) {
    const bounds = e.currentTarget.getBoundingClientRect();
    const fraction = (e.clientX - bounds.left) / bounds.width;
    setCursor(Math.round(Math.max(0, Math.min(1, fraction)) * (length - 1)));
  }
  return (
    <div className="trend-plot">
      <div className="trend-axis">
        <span>{formatCount(ceiling)}</span>
        <span>0</span>
      </div>
      <svg
        role="img"
        aria-label={description}
        viewBox="0 -5 1000 110"
        preserveAspectRatio="none"
        onPointerMove={selectPoint}
        onPointerDown={selectPoint}
      >
        {[0, 50, 100].map((n) => (
          <line key={n} x1="0" x2="1000" y1={n} y2={n} stroke="var(--line)" />
        ))}
        <line
          x1={x(cursor)}
          y1="0"
          x2={x(cursor)}
          y2="100"
          stroke="var(--hint)"
          strokeDasharray="4 4"
        />
        <path
          d={values
            .map((v, i) =>
              v === undefined
                ? ""
                : (values[i - 1] === undefined ? "M" : "L") + x(i) + "," + y(v),
            )
            .join(" ")}
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
        />
        {values.map((v, i) =>
          v === undefined ? null : (
            <line
              key={i}
              x1={x(i)}
              x2={x(i)}
              y1={y(v)}
              y2={y(v)}
              stroke="currentColor"
              strokeLinecap="round"
              strokeWidth={i === cursor ? 10 : 5}
            />
          ),
        )}
      </svg>
      <div className="trend-ticks">
        {[0, Math.floor(length / 2), length - 1].map((i) => (
          <span key={i}>{tick(i)}</span>
        ))}
      </div>
    </div>
  );
}
