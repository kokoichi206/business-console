import { jstDay } from "@business-console/contracts/time";
import preview from "../../.storybook/preview.tsx";
import { fn } from "storybook/test";
import { SiteTable } from "./SiteTable.tsx";
const meta = preview.meta({
  title: "Sites/SiteTable",
  component: SiteTable,
  decorators: [
    (Story) => (
      <div className="site-pair">
        <Story />
      </div>
    ),
  ],
  args: {
    days: 7,
    sort: null,
    change: fn(),
    report: {
      id: "blog",
      failed: false,
      snapshot: {
        fetched: new Date("2026-01-02T14:30:00+09:00"),
        rows: [
          [jstDay.parse("2026-01-02"), "page_view", 123],
          [jstDay.parse("2026-01-02"), "first_visit", 16],
        ],
      },
    },
  },
});
export const Events = meta.story({ name: "イベント別の集計" });
export const Unavailable = meta.story({
  name: "取得に失敗したとき",
  args: { report: { id: "blog", failed: true, snapshot: null } },
});
