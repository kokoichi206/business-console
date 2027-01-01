import preview from "../../.storybook/preview.tsx";
import { expect } from "storybook/test";
import { Posts } from "./Posts.tsx";
import { publication } from "@business-console/contracts/publications";
const post = publication.parse({
  channel: "Web",
  id: "sample",
  target: "制作日誌",
  published: "2026-01-01",
  url: "https://example.com/",
  metrics: [
    { at: "2026-01-02T12:00:00+09:00", name: "表示", value: 102, unit: "回" },
    { at: "2026-01-01T12:00:00+09:00", name: "表示", value: 88, unit: "回" },
  ],
});
const meta = preview.meta({
  title: "Publications/Posts",
  component: Posts,
  args: { title: "記事", posts: [post] },
});
export const Change = meta.story({ name: "前回との比較" });
export const More = meta.story({
  name: "一覧の展開",
  args: {
    posts: Array.from({ length: 8 }, (_, i) => ({
      ...post,
      id: String(i + 1),
    })),
  },
  play: async ({ canvas, userEvent }) => {
    await expect(canvas.getAllByRole("link")).toHaveLength(6);
    await userEvent.click(canvas.getByRole("button", { name: "もっと見る" }));
    await expect(canvas.getAllByRole("link")).toHaveLength(8);
  },
});
