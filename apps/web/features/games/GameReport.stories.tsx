import { jstDay, shifted } from "@business-console/contracts/time";
import { useState, type ComponentProps } from "react";
import { expect, fn } from "storybook/test";
import type { Snapshot } from "@business-console/contracts/analytics";
import preview from "../../.storybook/preview.tsx";
import { GameReport } from "./GameReport.tsx";

const start = new Date("2026-01-02T12:00:00+09:00");
const data: Snapshot = {
  days: [
    {
      day: jstDay.parse("2026-01-02"),
      fetched: shifted(start, 12, "hour"),
      points: [
        [start, "/alpha", "Direct", 11],
        [shifted(start, 3, "hour"), "/alpha", "Search", 13],
        [shifted(start, 4, "hour"), "/alpha", "Direct", 7],
        [shifted(start, 5, "hour"), "/beta", "Direct", 6],
      ],
    },
    { day: jstDay.parse("2026-01-01"), fetched: start, points: [] },
  ],
  launches: [],
  running: false,
  error: null,
  started: null,
};
function Example(args: ComponentProps<typeof GameReport>) {
  const [query, setQuery] = useState(args.query);
  return (
    <GameReport
      {...args}
      query={query}
      filter={(key, value) => {
        const next = new URLSearchParams(query);
        next.set(key, value);
        setQuery(next);
      }}
    />
  );
}
const meta = preview.meta({
  title: "Games/GameReport",
  component: GameReport,
  args: {
    data,
    query: new URLSearchParams("window=3"),
    filter: fn(),
    update: fn().mockResolvedValue(undefined),
    failed: false,
    busy: false,
  },
  render: (args) => <Example {...args} />,
});
export const Recent = meta.story({
  name: "行の選択と期間の変更",
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "/beta の詳細" }));
    await expect(canvas.getByRole("heading", { name: "/beta" })).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "全期間" }));
    await expect(canvas.getByText("日別の開始回数")).toBeVisible();
  },
});
export const Launch = meta.story({
  name: "公開後と全期間",
  args: {
    data: { ...data, launches: [{ path: "/alpha", launched: start }] },
    query: new URLSearchParams("period=launch&window=3"),
  },
});
export const Stale = meta.story({
  name: "取得に失敗したとき",
  args: { failed: true },
});
export const Dark = meta.story({ name: "ダーク", globals: { theme: "dark" } });
