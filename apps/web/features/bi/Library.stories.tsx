import { useState } from "react";
import { fn, expect } from "storybook/test";
import preview from "../../.storybook/preview.tsx";
import { Library, reports } from "./Library.tsx";
const meta = preview.meta({
  title: "BI/Library",
  component: Library,
  args: {
    selection: { board: "", tags: [] },
    select: fn(),
    follow: fn(),
    categories: [
      ...new Set(reports.map((r) => r.board)),
      "長いカテゴリー名の例を狭い画面で表示",
    ],
    tags: [...new Set(reports.flatMap((r) => r.tags))],
    saved: false,
    onSave: fn(),
  },
  render: function Example(args) {
    const [selection, select] = useState(args.selection);
    return (
      <div className="bi">
        <Library {...args} selection={selection} select={select} />
      </div>
    );
  },
});
export const Browse = meta.story({
  name: "カテゴリーと複数タグでレポートを探す",
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "ゲーム" }));
    await userEvent.click(canvas.getByRole("button", { name: "#GA4" }));
    await userEvent.click(canvas.getByRole("button", { name: "#継続率" }));
    await expect(canvas.getAllByRole("link")).toHaveLength(1);
    await expect(canvas.getByRole("link", { name: "DAU・再訪" })).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "すべて解除" }));
    await expect(canvas.getAllByRole("link")).toHaveLength(reports.length);
  },
});
