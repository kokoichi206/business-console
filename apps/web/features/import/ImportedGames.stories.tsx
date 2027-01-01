import { useState } from "react";
import preview from "../../.storybook/preview.tsx";
import { expect, fn } from "storybook/test";
import { gameMinute } from "./csv.ts";
import { ImportedGames } from "./ImportedGames.tsx";

const meta = preview.meta({
  title: "Import/ImportedGames",
  component: ImportedGames,
  args: {
    games: new Map([
      [
        "サンプル A",
        new Map([
          [gameMinute.parse("2026-01-02 10:00"), 4],
          [gameMinute.parse("2026-01-02 12:00"), 10],
        ]),
      ],
      ["サンプル B", new Map([[gameMinute.parse("2026-01-02 12:00"), 1]])],
    ]),
    filter: fn(),
    query: new URLSearchParams(),
  },
  render: function Example(args) {
    const [query, setQuery] = useState(args.query);
    return (
      <ImportedGames
        {...args}
        query={query}
        filter={(key, v) => {
          const next = new URLSearchParams(query);
          next.set(key, v);
          setQuery(next);
        }}
      />
    );
  },
});
export const Observations = meta.story({
  name: "観測が複数ある場合と 1 件の場合",
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /サンプル B/ }));
    await expect(
      canvas.getByRole("img", { name: "サンプル B の推移" }),
    ).toBeVisible();
  },
});
