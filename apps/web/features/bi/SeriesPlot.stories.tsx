import { expect, fireEvent } from "storybook/test";
import preview from "../../.storybook/preview.tsx";
import { SeriesPlot } from "./SeriesPlot.tsx";
import { comparison } from "./examples.ts";
import "../../bi.css";
const meta = preview.meta({
  title: "BI/SeriesPlot",
  component: SeriesPlot,
  args: {
    series: comparison,
    rows: Array.from({ length: 16 }, (_, i) => ({
      label: "2027-01-01 " + String(i).padStart(2, "0") + ":00",
      values: [
        [8, 23, 31, 28, 48, 98, 84, null, 56, 30, 32, 22, 12, 13, 18, 16][i] ??
          null,
        [0, 2, 4, 5, 3, 5, 8, 12, 8, 4, 3, 2, 1, 3, 1, 2][i] ?? null,
        [12, 19, 28, 24, 32, 34, 40, 59, 68, 44, 42, 26, 26, 22, 14, 20][i] ??
          null,
      ],
    })),
  },
  render: (args) => (
    <div className="bi">
      <SeriesPlot {...args} />
    </div>
  ),
});
export const Compare = meta.story({
  name: "異なる目盛りと部分欠測",
  play: async ({ canvas }) => {
    const range = canvas.getByRole("slider", { name: "比較する日時" });
    await fireEvent.input(range, { target: { value: "0" } });
    await expect(range).toHaveAttribute("aria-valuetext", "2027-01-01 00:00");
    await expect(canvas.getByText("0", { selector: "b" })).toBeVisible();
    await fireEvent.input(range, { target: { value: "15" } });
  },
});
