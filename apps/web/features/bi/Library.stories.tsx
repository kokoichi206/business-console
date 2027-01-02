import { useState } from "react";
import { fn, expect } from "storybook/test";
import preview from "../../.storybook/preview.tsx";
import { Library, reports, tabNames } from "./Library.tsx";
const meta = preview.meta({
  title: "BI/Library",
  component: Library,
  args: {
    selection: { board: "" },
    select: fn(),
    follow: fn(),
    tags: tabNames([
      ...new Set(reports.map((r) => r.board)),
      "長いタグ名の例を狭い画面で表示",
    ]),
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
  name: "タグを切り替えてレポートを探す",
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "ゲーム" }));
    await expect(canvas.getAllByRole("link")).toHaveLength(2);
    await userEvent.click(canvas.getByRole("button", { name: "SNS" }));
    await expect(canvas.getAllByRole("link")).toHaveLength(1);
    await expect(canvas.getByRole("link", { name: "X 投稿" })).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "すべて" }));
    await expect(canvas.getAllByRole("link")).toHaveLength(reports.length);
  },
});
