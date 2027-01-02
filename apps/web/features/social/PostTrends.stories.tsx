import { expect } from "storybook/test";
import preview from "../../.storybook/preview.tsx";
import { PostTrends } from "./PostTrends.tsx";

function example(
  key: string,
  text: string,
  offset: number,
  values: (number | null)[],
) {
  const published = Date.parse("2026-10-01T03:00:00Z") + offset * 3600000;
  const samples = values.map((count, i) => ({
    at: published + i * 1800000,
    metrics:
      count === null
        ? null
        : { impression_count: count, url_link_clicks: Math.floor(count / 25) },
    error: count === null ? "取得失敗" : null,
  }));
  return {
    post: {
      account: "demo",
      external_key: key,
      status: "published" as const,
      scheduled: null,
      published,
      url: null,
      text,
      metadata: {},
      post_id: null,
      next: null,
      latest: samples.at(-1) ?? null,
    },
    samples,
  };
}
const meta = preview.meta({
  title: "Social/PostTrends",
  component: PostTrends,
  decorators: [
    (Story) => (
      <div className="bi post-board">
        <Story />
      </div>
    ),
  ],
  args: {
    reports: [
      example(
        "demo-1",
        "朝の散歩で見つけた小さな春",
        0,
        [0, 15, 20, 42, 67, 78, 90, 98, 103, 145, 160, 185, 199],
      ),
      example("demo-2", "夜の街を歩く", 36, [
        0,
        24,
        55,
        57,
        null,
        80,
        128,
        145,
        154,
        158,
        161,
        164,
        169,
      ]),
    ],
  },
});
export const Compare = meta.story({
  play: async ({ canvas, userEvent }) => {
    await userEvent.selectOptions(
      canvas.getByRole("combobox", { name: "指標" }),
      "ctr",
    );
    await expect(canvas.getByRole("img", { name: /クリック率/ })).toBeVisible();
    await expect(canvas.getByRole("row", { name: /1 時間/ })).toHaveTextContent(
      "0.00%",
    );
    await expect(canvas.getByRole("slider")).toBeVisible();
  },
});
export const Single = meta.story({
  args: {
    reports: [
      example(
        "demo",
        "ひとつの観測点から始まる長いタイトルの投稿".repeat(4),
        0,
        [15],
      ),
    ],
  },
});
