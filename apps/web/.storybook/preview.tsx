import docs from "@storybook/addon-docs";
import { definePreview } from "@storybook/react-vite";
import a11y from "@storybook/addon-a11y";
import "../style.css";

export default definePreview({
  addons: [docs(), a11y()],
  tags: ["autodocs"],
  initialGlobals: { theme: "light" },
  globalTypes: {
    theme: {
      description: "配色",
      toolbar: {
        icon: "circlehollow",
        items: [
          { value: "light", title: "ライト" },
          { value: "dark", title: "ダーク" },
        ],
        dynamicTitle: true,
      },
    },
  },
  parameters: { layout: "padded", a11y: { test: "error" } },
  decorators: [
    (Story, context) => {
      document.documentElement.dataset.theme =
        context.globals.theme === "dark" ? "dark" : "light";
      return (
        <main lang="ja">
          <Story />
        </main>
      );
    },
  ],
});
