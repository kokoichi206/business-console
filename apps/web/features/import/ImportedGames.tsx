import { formatCount } from "../../formatCount.ts";
import { z } from "zod";
import { jst } from "@business-console/contracts/time";
import { gameMinute, ranges, type Games } from "./csv.ts";
const intervals = [1, 3, 6, 12, 24];

const saved = z.array(
  z.tuple([z.string(), z.array(z.tuple([gameMinute, z.number()]))]),
);
export function savedGames(): Games {
  const raw = sessionStorage.getItem("games");
  return new Map(
    (raw ? saved.parse(JSON.parse(raw)) : []).map(([game, values]) => [
      game,
      new Map(values),
    ]),
  );
}
export function ImportedGames({
  games,
  query,
  filter,
}: {
  games: Games;
  query: URLSearchParams;
  filter: (name: string, value: string) => void;
}) {
  const hours = intervals.find((n) => String(n) === query.get("hours")) ?? 24;
  const entries = ranges(games, hours);
  const selected =
    entries.find((g) => g.name === query.get("game")) ?? entries[0];
  if (!selected) return null;
  const max = Math.max(...selected.values.map((v) => v[1]), 1);
  const min = Math.min(...selected.values.map((v) => v[1]));
  const times = selected.values.map(([t]) => t.getTime());
  const start = Math.min(...times);
  const span = Math.max(...times) - start;
  const coords = selected.values.map(([t, n]) => ({
    label: jst(t).format("HH:mm") + "　" + formatCount(n) + " 回",
    x: span ? 4 + (592 * (t.getTime() - start)) / span : 300,
    y: 112 - (104 * (n - min)) / (max - min || 1),
  }));
  return (
    <section>
      <div className="line">
        <h2>ゲーム別のプレイ開始回数</h2>
        <select
          aria-label="集計期間"
          value={hours}
          onChange={(e) => filter("hours", e.target.value)}
        >
          {intervals.map((n) => (
            <option key={n} value={n}>
              直近 {n} 時間
            </option>
          ))}
        </select>
      </div>
      <p>ゲームごとに最終観測から同日内を集計します（日本時間）。</p>
      <figure>
        <figcaption>{selected.name} の当日累計</figcaption>
        <svg
          role="img"
          aria-label={selected.name + " の推移"}
          viewBox="0 0 600 120"
        >
          <polyline
            points={coords.map((p) => [p.x, p.y].join(",")).join(" ")}
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
          />
          {coords.map((p) => (
            <rect
              key={p.x}
              x={p.x - 2.5}
              y={p.y - 2.5}
              width="5"
              height="5"
              fill="currentColor"
            >
              <title>{p.label}</title>
            </rect>
          ))}
        </svg>
        <div className="line">
          <span>
            {selected.first &&
              jst(selected.first[0]).format("YYYY-MM-DD HH:mm")}
            　{formatCount(selected.first?.[1] ?? 0)} 回
          </span>
          {selected.last && selected.delta !== null && (
            <span>
              {jst(selected.last[0]).format("HH:mm")}　
              {formatCount(selected.last[1])} 回
            </span>
          )}
        </div>
      </figure>
      <div className="game header">
        <span>ゲーム</span>
        <span>観測範囲</span>
        <span>増加分</span>
        <span>当日累計</span>
      </div>
      {entries.map((g) => (
        <button
          key={g.name}
          className="game"
          aria-pressed={g === selected}
          onClick={() => filter("game", g.name)}
        >
          <span>{g.name}</span>
          <span>
            {g.first && jst(g.first[0]).format("MM-DD HH:mm")}
            {g.delta !== null &&
              g.last &&
              "〜" + jst(g.last[0]).format("HH:mm")}
          </span>
          <b>{g.delta === null ? "—" : formatCount(g.delta)}</b>
          <span>{g.last && formatCount(g.last[1])}</span>
        </button>
      ))}
      {entries.some((g) => g.delta === null) && (
        <p>観測が 1 回のゲームは増加分を表示できません。</p>
      )}
    </section>
  );
}
