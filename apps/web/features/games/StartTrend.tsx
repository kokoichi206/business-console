import { formatCount } from "../../formatCount.ts";
import { day, hour, jst } from "@business-console/contracts/analytics";
export function StartTrend({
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
                (p.n === null ? " は欠測" : " に " + formatCount(p.n) + " 回"),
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
              {formatCount((i * ceiling) / 2)}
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
                  {formatCount(n)}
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
                  {label}　{formatCount(n)} 回
                </title>
              </rect>
            </g>
          ),
        )}
      </svg>
    </figure>
  );
}
