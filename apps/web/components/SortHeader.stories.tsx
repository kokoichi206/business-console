import preview from "../.storybook/preview.tsx";
import { useState, type ComponentProps } from "react";
import { expect, fn } from "storybook/test";
import { SortHeader } from "./SortHeader.tsx";
function SortTable(args: ComponentProps<typeof SortHeader>) {
  const [asc, setAsc] = useState(args.asc);
  return (
    <table className="game-table">
      <thead>
        <tr>
          <SortHeader
            {...args}
            asc={asc}
            onClick={() => {
              setAsc(!asc);
              args.onClick();
            }}
          />
        </tr>
      </thead>
      <tbody>
        {(asc ? [2, 8] : [8, 2]).map((n) => (
          <tr key={n}>
            <td>{n}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
const meta = preview.meta({
  title: "Components/SortHeader",
  component: SortHeader,
  args: { active: true, asc: false, label: "開始回数", onClick: fn() },
  render: (args) => <SortTable key={String(args.asc)} {...args} />,
});
export const Direction = meta.story({
  name: "並べ替え",
  play: async ({ canvas, userEvent }) => {
    const header = canvas.getByRole("columnheader");
    await expect(header).toHaveAttribute("aria-sort", "descending");
    await userEvent.click(canvas.getByRole("button"));
    await expect(header).toHaveAttribute("aria-sort", "ascending");
  },
});
