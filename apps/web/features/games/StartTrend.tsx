import { formatCount } from "../../formatCount.ts";
import { day, hour, jst } from "@business-console/contracts/analytics";
export function StartTrend({
  bins,
  start,
  daily,
  provisionalFrom,
  comparisonEnd,
}: {
  bins: (number | null)[];
  start: number;
  daily: boolean;
  provisionalFrom?: number | undefined;
  comparisonEnd?: number;
}) {
  const max = Math.max(2, ...bins.filter((n) => n !== null));
  const step = 10 ** Math.floor(Math.log10(max / 2));
  const ceiling = Math.ceil(max / (2 * step)) * 2 * step;
  const short = bins.filter((n) => n !== null).length <= 6;
  const points = bins.map((n, i) => ({
    n,
    provisional:
      provisionalFrom !== undefined && start + i * hour >= provisionalFrom,
    extra:
      !daily &&
      comparisonEnd !== undefined &&
      start + i * hour >= comparisonEnd,
    x: bins.length === 1 ? 197 : 49 + (i * 296) / (bins.length - 1),
    y: 147 - (115 * (n ?? 0)) / ceiling,
    label: daily
      ? jst(start + i * day)
          .slice(5, 10)
          .replace("-", "/")
      : jst(start + i * hour).slice(11),
  }));
  const extra = points.find((p) => p.extra);
  const division = extra ? extra.x - 148 / (bins.length - 1) : undefined;
  const description = (p: (typeof points)[number]) =>
    p.label +
    (p.n === null
      ? p.provisional
        ? " 未報告"
        : " は欠測"
      : " に " + formatCount(p.n) + " 回" + (p.provisional ? "（暫定）" : ""));
  return (
    <figure className="trend">
      <figcaption>
        {daily ? "日別の開始回数" : "1 時間ごとの開始回数"}
      </figcaption>
      <svg
        viewBox="0 0 374 185"
        role="img"
        aria-label={"開始回数の推移。" + points.map(description).join("、")}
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
        {division !== undefined && (
          <g>
            <rect
              x={division}
              y="25"
              width={355 - division}
              height="127"
              fill="currentColor"
              opacity="0.06"
            />
            <line
              x1={division}
              x2={division}
              y1="25"
              y2="152"
              stroke="var(--hint)"
              strokeDasharray="2 3"
            />
          </g>
        )}
        {points.map((p, i) => {
          const prev = points[i - 1];
          const showLabel =
            bins.length <= 6 ||
            (i % Math.ceil(bins.length / 5) === 0 &&
              i < bins.length - Math.ceil(bins.length / 9)) ||
            i === bins.length - 1;
          return (
            <g key={i}>
              {p.n !== null && prev && prev.n !== null && (
                <line
                  x1={prev.x}
                  y1={prev.y}
                  x2={p.x}
                  y2={p.y}
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeDasharray={p.provisional ? "4 3" : undefined}
                />
              )}
              {p.n === null ? (
                !p.provisional && (
                  <text x={p.x} y="151">
                    —
                  </text>
                )
              ) : (
                <>
                  {p.provisional ? (
                    <circle
                      cx={p.x}
                      cy={p.y}
                      r="3"
                      stroke="currentColor"
                      strokeWidth="2"
                      fill="var(--bg)"
                    />
                  ) : (
                    <rect
                      x={p.x - 3}
                      y={p.y - 3}
                      width="6"
                      height="6"
                      fill="currentColor"
                    />
                  )}
                  {short && bins.length <= 12 && (
                    <text className="point-count" x={p.x} y={p.y - 11}>
                      {formatCount(p.n)}
                    </text>
                  )}
                </>
              )}
              {showLabel && (
                <text x={p.x} y="171">
                  {p.label}
                </text>
              )}
              <rect
                x={p.x - 6}
                y="0"
                width="12"
                height="154"
                fill="transparent"
              >
                <title>{description(p)}</title>
              </rect>
            </g>
          );
        })}
      </svg>
      {extra && extra.n !== null && (
        <strong>
          {extra.label.slice(0, 2)} 時台の途中経過　{formatCount(extra.n)} 回
        </strong>
      )}
      {provisionalFrom !== undefined && (
        <small>
          点線と白丸は直近 6 時間の暫定値です。
          {extra && <>網掛け部分（{extra.label} 以降）は比較対象外です。</>}
          空白は未報告です。
        </small>
      )}
    </figure>
  );
}
