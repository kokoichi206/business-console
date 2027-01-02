import { useState } from "react";
import { expect, fn } from "storybook/test";
import preview from "../../.storybook/preview.tsx";
import { RefreshSettings } from "./RefreshSettings.tsx";
import "../../bi.css";

const meta = preview.meta({
  title: "BI/RefreshSettings",
  component: RefreshSettings,
  args: { frequency: 15, pause: undefined, change: fn() },
  render: function Example(args) {
    const [settings, set] = useState(args);
    return (
      <div className="bi">
        <div className="bi-workspace">
          <div className="bi-settings">
            <RefreshSettings
              {...settings}
              change={(frequency, pause) => set({ ...args, frequency, pause })}
            />
          </div>
        </div>
      </div>
    );
  },
});
export const Hourly = meta.story({
  name: "毎時の休止範囲と更新候補を確認する",
  play: async ({ canvas, userEvent }) => {
    await userEvent.selectOptions(
      canvas.getByLabelText("自動更新の休止時間"),
      "hour",
    );
    await userEvent.selectOptions(canvas.getByLabelText("再開"), "52");
    await expect(canvas.getByRole("alert")).toHaveTextContent(
      "自動更新されません",
    );
    await userEvent.selectOptions(canvas.getByLabelText("休止開始"), "55");
    await userEvent.selectOptions(canvas.getByLabelText("再開"), "10");
    await expect(canvas.getByText(/毎時 55 分〜翌時 10 分/)).toBeVisible();
    await expect(canvas.queryByRole("alert")).toBeNull();
  },
});
