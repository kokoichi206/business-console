import type { GameTrendHistory } from "@business-console/contracts/site-events";
import preview from "../../.storybook/preview.tsx";
import { GameTrends } from "./GameTrends.tsx";

const meta = preview.meta({
  title: "Games/GameTrends",
  component: GameTrends,
  decorators: [
    (Story) => (
      <div className="insights weekly-games">
        <div className="game-trends">
          <Story />
        </div>
      </div>
    ),
  ],
  args: {
    interval: "1440",
    end: Date.parse("2026-12-31T00:00:00+09:00"),
    event: "level_start",
    label: "開始",
    metric: 2,
    pinned: [
      {
        path: "/forest/",
        pair: {
          recent: ["/forest/", "level_start", 20, 14, "recent"],
          previous: ["/forest/", "level_start", 18, 14, "previous"],
        },
      },
      {
        path: "/moon/",
        pair: { recent: ["/moon/", "level_start", 12, 7, "recent"] },
      },
    ],
    history: [4, 6, 0, 3, 5, 10, 8, 9, 11, 13, 8, 15].map(
      (value, i): GameTrendHistory[number] =>
        i === 6
          ? []
          : [
              ["/forest/", value, Math.floor(value * 0.7)],
              ["/moon/", 17 - i, 12 - i],
            ],
    ),
  },
});
export const Daily = meta.story({ name: "日別の比較と欠測" });

export const Partial = meta.story({
  name: "途中経過を各時間の同じ分数で比較",
  args: {
    interval: "60",
    observedMinutes: 18,
    history: Array.from({ length: 22 }, (_, i): GameTrendHistory[number] => [
      ["/forest/", i + 1, 1],
      ["/moon/", 23 - i, 2],
    ]),
  },
});
