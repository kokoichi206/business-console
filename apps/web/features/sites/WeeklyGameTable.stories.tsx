import { useState, type ComponentProps } from "react";
import { fn } from "storybook/test";
import type { PageRow } from "@business-console/contracts/site-events";
import preview from "../../.storybook/preview.tsx";
import { GameEventTable } from "./GameEventTable.tsx";

function Example(args: ComponentProps<typeof GameEventTable>) {
  const [sort, setSort] = useState({
    requested: args.requested,
    ascending: args.ascending,
  });
  return (
    <div className="insights">
      <GameEventTable
        {...args}
        {...sort}
        select={(requested, ascending) => {
          setSort({ requested, ascending });
          args.select(requested, ascending);
        }}
      />
    </div>
  );
}

const rows: PageRow[] = [
  ["/sample", "invite_open", 48, 30, "recent"],
  ["/sample", "invite_open", 31, 23, "previous"],
  ["/sample", "invite_complete", 21, 19, "recent"],
  ["/archive", "custom_event", 6, 3, "previous"],
  ...Array.from({ length: 27 }, (_, i): PageRow[] => {
    const path = i === 0 ? "/sample" : "/example-" + i;
    return [
      [path, "level_start", i * 70, i * 10, "recent"],
      [path, "level_start", 1200, i * 6, "previous"],
      [path, "level_end", i * 45, i * 7, "recent"],
      [path, "page_view", i * 90, i * 14, "recent"],
      [path, "share", i * 2, i, "recent"],
      [path, "scroll", i * 3, i, "recent"],
      [path, "first_visit", i, i, "recent"],
    ];
  }).flat(),
];
const meta = preview.meta({
  title: "Games/WeeklyGameTable",
  component: GameEventTable,
  args: {
    interval: "week",
    end: Date.parse("2026-12-31T00:00:00+09:00"),
    rows,
    requested: "invite_open",
    ascending: false,
    select: fn(),
  },
  render: (args) => <Example {...args} />,
});
export const Invite = meta.story({
  name: "招待の開封とほかのイベントの週間比較",
});
export const HalfHour = meta.story({
  name: "30 分ごとの比較",
  args: { interval: "30", requested: "level_start" },
});

export const Provisional = meta.story({
  name: "ゲーム別の速報と未報告のイベント",
  args: {
    interval: "60",
    requested: null,
    rows: [],
    live: {
      recent: {
        covered: 60,
        omitted: false,
        pages: [
          { path: "/forest/", views: 62, peak: 8 },
          { path: "/moon/", views: 46, peak: 11 },
        ],
      },
      previous: {
        covered: 60,
        omitted: false,
        pages: [{ path: "/forest/", views: 40, peak: 7 }],
      },
    },
  },
});
