import preview from "../.storybook/preview.tsx";
import { useState, type ComponentProps } from "react";
import { expect, fn } from "storybook/test";
import { Choice } from "./Choice.tsx";
function Period(args: ComponentProps<typeof Choice>) {
  const [value, setValue] = useState(args.value);
  return (
    <Choice
      {...args}
      value={value}
      onChange={(v) => {
        setValue(v);
        args.onChange(v);
      }}
    />
  );
}
const meta = preview.meta({
  title: "Components/Choice",
  component: Choice,
  args: {
    name: "集計期間",
    choices: [
      ["1", "当日"],
      ["7", "7 日"],
      ["28", "28 日"],
    ],
    value: "1",
    onChange: fn(),
  },
  render: (args) => <Period key={args.value} {...args} />,
});
export const Range = meta.story({
  name: "集計期間",
  play: async ({ canvas, userEvent, args }) => {
    const week = canvas.getByRole("button", { name: "7 日" });
    await userEvent.click(week);
    await expect(week).toHaveAttribute("aria-pressed", "true");
    await expect(canvas.getByRole("button", { name: "当日" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    await expect(args.onChange).toHaveBeenCalledWith("7");
  },
});
