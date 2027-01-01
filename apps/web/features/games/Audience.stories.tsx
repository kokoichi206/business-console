import { jstDay } from "@business-console/contracts/time";
import preview from "../../.storybook/preview.tsx";
import { expect } from "storybook/test";
import { AudienceCharts } from "./Audience.tsx";

const meta = preview.meta({
  title: "Games/Audience",
  component: AudienceCharts,
  args: {
    history: Array.from({ length: 8 }, (_, i) => ({
      day: jstDay.parse("2026-12-0" + (i + 1)),
      fetched: new Date("2026-12-09T12:00:00+09:00"),
      payload: {
        site: { active: 100 + i * 10, total: 140 + i * 10 },
        returning: { active: 20, total: 25 },
        firstSession: null,
        players: { active: 30, total: 36 },
        games: [
          {
            path: "/demo",
            active: 20,
            total: 25,
            unionYesterday: 40,
            unionWeekAgo: i === 7 ? 45 : null,
          },
          {
            path: "/sample",
            active: 10,
            total: 14,
            unionYesterday: null,
            unionWeekAgo: null,
          },
        ],
      },
    })),
  },
});
export const Daily = meta.story({
  name: "同じゲームを再び遊んだ割合",
  play: async ({ canvas, userEvent }) => {
    await expect(canvas.getByText("20.0%")).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "/sample" }));
    await expect(canvas.getByText("14 人")).toBeVisible();
    await expect(canvas.getAllByText("—")).toHaveLength(2);
  },
});
