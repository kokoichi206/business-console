import preview from "../../.storybook/preview.tsx";
import { StartTrend } from "./StartTrend.tsx";
const meta = preview.meta({
  title: "Games/StartTrend",
  component: StartTrend,
  args: {
    bins: [6, 2, 9, 14, 5, 7],
    daily: false,
    start: Date.parse("2026-01-01T12:00:00+09:00"),
  },
});
export const Hours = meta.story({ name: "時間別" });
export const Missing = meta.story({
  name: "日別の欠測とゼロ",
  args: { bins: [9, 4, null, 0, 5, 2], daily: true },
});
export const Single = meta.story({
  name: "観測 1 件",
  args: { bins: [3], daily: true },
});

export const Provisional = meta.story({
  name: "暫定値と未報告の時間帯",
  args: {
    bins: [2, 8, 10, 14, 11, 6, null, null, null],
    provisionalFrom: Date.parse("2026-01-01T15:00:00+09:00"),
    comparisonEnd: Date.parse("2026-01-01T17:00:00+09:00"),
  },
});
