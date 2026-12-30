import preview from "../.storybook/preview.tsx";
import { expect, fn } from "storybook/test";
import { RefreshButton } from "./RefreshButton.tsx";
const meta = preview.meta({
  title: "Components/RefreshButton",
  component: RefreshButton,
  args: { target: "実績", busy: false, onClick: fn() },
});
export const Ready = meta.story({
  name: "更新",
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.click(canvas.getByRole("button", { name: "実績を更新" }));
    await expect(args.onClick).toHaveBeenCalledOnce();
  },
});
export const Busy = meta.story({
  name: "更新中",
  args: { busy: true },
  play: async ({ canvas }) => {
    await expect(
      canvas.getByRole("button", { name: "実績を更新中…" }),
    ).toBeDisabled();
  },
});
