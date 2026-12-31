import preview from "../../.storybook/preview.tsx";
import { StartPulse } from "./LiveStarts.tsx";
import { fn } from "storybook/test";
const meta = preview.meta({
  title: "Games/LiveStarts",
  component: StartPulse,
  args: {
    report: {
      fetched: Date.parse("2026-12-30T12:00:00+09:00"),
      counts: [
        0, 1, 3, 2, 0, 5, 4, 7, 8, 11, 2, 5, 4, 6, 7, 8, 3, 4, 7, 1, 4, 6, 7, 3,
        2, 6, 1, 9, 11, 4,
      ],
    },
    failed: false,
    busy: false,
    refresh: fn(),
  },
});
export const Recent = meta.story({ name: "直近 30 分の開始速報" });
export const Stale = meta.story({
  name: "更新失敗時の表示",
  args: { failed: true },
});
