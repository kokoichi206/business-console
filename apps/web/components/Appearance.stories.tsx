import preview from "../.storybook/preview.tsx";
import { expect } from "storybook/test";
import { Appearance } from "./Appearance.tsx";
const meta = preview.meta({
  title: "Components/Appearance",
  component: Appearance,
});
export const Theme = meta.story({
  name: "配色の切り替え",
  play: async ({ canvas, userEvent, canvasElement }) => {
    const dark = canvas.getByRole("radio", { name: "ダーク" });
    await userEvent.click(dark);
    await expect(dark).toBeChecked();
    await expect(canvasElement.ownerDocument.documentElement).toHaveAttribute(
      "data-theme",
      "dark",
    );
    await userEvent.click(canvas.getByRole("radio", { name: "ライト" }));
  },
});
