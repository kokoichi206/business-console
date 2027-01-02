import { z } from "zod";
import type { MouseEventHandler } from "react";

import "../../bi.css";

const crossTabs = ["SNS", "収益", "取り込み"];
export function tabNames(tags: string[]) {
  return [
    ...new Set([
      "ゲーム",
      "ブログ",
      "アプリ",
      "動画",
      "サイト",
      ...tags.filter((t) => !crossTabs.includes(t)),
      ...crossTabs,
    ]),
  ];
}
export const reports = [
  {
    board: "ゲーム",
    title: "ゲーム別の行動",
    href: "/games",
  },
  {
    board: "ゲーム",
    title: "DAU・再訪",
    href: "/games?gamesView=audience",
  },
  {
    board: "SNS",
    title: "X 投稿",
    href: "/bi?view=social",
  },
  {
    board: "動画",
    title: "動画の比較",
    href: "/videos",
  },
  {
    board: "動画",
    title: "チャンネル日別",
    href: "/bi?view=youtube",
  },
  {
    board: "収益",
    title: "広告収益",
    href: "/bi?view=adsense",
  },
  { board: "サイト", title: "サイトの比較", href: "/sites" },
  {
    board: "取り込み",
    title: "取り込み実績",
    href: "/bi?view=imports",
  },
];

const selected = z.object({ board: z.string() });
export type Selection = z.infer<typeof selected>;
const filterKey = "bi.selection";
export function readFilter(): Selection {
  const raw = localStorage.getItem(filterKey);
  return raw ? selected.parse(JSON.parse(raw)) : { board: "" };
}
export type LibraryControls = {
  selection: Selection;
  select: (filter: Selection) => void;
  follow: MouseEventHandler<HTMLAnchorElement>;
};
export function Library({
  selection,
  select,
  follow,
  tags,
  saved,
  onSave,
}: LibraryControls & {
  tags: string[];
  saved: boolean;
  onSave: () => void;
}) {
  const links = reports.filter(
    (r) => !selection.board || selection.board === r.board,
  );
  return (
    <div className="bi-library">
      <div className="bi-tabs" role="group" aria-label="タグで切り替え">
        {["", ...tags].map((tag) => (
          <button
            key={tag}
            className={tag === "SNS" ? "bi-cross-tab" : ""}
            aria-pressed={selection.board === tag}
            onClick={() => select({ board: tag })}
          >
            {tag || "すべて"}
          </button>
        ))}
        {(!saved || selection.board) && (
          <button
            className="bi-pin"
            disabled={saved}
            onClick={() => {
              localStorage.setItem(filterKey, JSON.stringify(selection));
              onSave();
            }}
          >
            {saved ? "初期表示に設定済み" : "この端末の初期表示にする"}
          </button>
        )}
      </div>
      {links.length > 0 && (
        <div className="bi-reports" role="group" aria-label="詳細レポート">
          <small>詳細レポート</small>
          {links.map((r) => (
            <a key={r.href} href={r.href} onClick={follow}>
              {r.title}
              <span aria-hidden="true">›</span>
            </a>
          ))}
        </div>
      )}
    </div>
  );
}
