import { expect } from "storybook/test";
import preview from "../../.storybook/preview.tsx";
import { History } from "./History.tsx";
const published = Date.parse("2026-01-01T00:00:00Z");
const meta = preview.meta({
  title: "Social/History",
  component: History,
  args: {
    post: {
      account: "sample",
      external_key: "sample-1",
      status: "published",
      scheduled: null,
      published,
      url: null,
      text: "投稿例",
      metadata: {},
      post_id: "123",
      next: null,
      latest: null,
    },
    samples: [
      {
        at: published + 3600000,
        metrics: { impression_count: 25, url_link_clicks: 0 },
        error: null,
      },
      { at: published + 3800000, metrics: null, error: "取得失敗" },
    ],
  },
});
export const Published = meta.story({
  play: async ({ canvas, userEvent }) => {
    await expect(canvas.getByText("0.00%")).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "全観測を表示" }));
    await expect(canvas.getByText("取得失敗")).toBeVisible();
  },
});
