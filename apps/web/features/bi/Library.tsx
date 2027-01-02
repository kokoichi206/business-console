import { z } from "zod";
import type { MouseEventHandler } from "react";
import { Choice } from "../../components/Choice.tsx";
import "../../bi.css";

export const reports = [
  {
    board: "ゲーム",
    tags: ["GA4", "速報"],
    title: "ゲーム別の行動",
    href: "/games",
  },
  {
    board: "ゲーム",
    tags: ["GA4", "継続率"],
    title: "DAU・再訪",
    href: "/games?gamesView=audience",
  },
  {
    board: "SNS",
    tags: ["X", "流入"],
    title: "X 投稿",
    href: "/bi?view=social",
  },
  {
    board: "動画",
    tags: ["YouTube", "視聴維持率"],
    title: "動画の比較",
    href: "/videos",
  },
  {
    board: "動画",
    tags: ["YouTube"],
    title: "チャンネル日別",
    href: "/bi?view=youtube",
  },
  {
    board: "収益",
    tags: ["AdSense"],
    title: "広告収益",
    href: "/bi?view=adsense",
  },
  { board: "サイト", tags: ["GA4"], title: "サイトの比較", href: "/sites" },
  {
    board: "取り込み",
    tags: ["CSV"],
    title: "取り込み実績",
    href: "/bi?view=imports",
  },
];
const selected = z.object({ board: z.string(), tags: z.array(z.string()) });
export type Selection = z.infer<typeof selected>;
const filterKey = "bi.selection";
export function readFilter(): Selection {
  const raw = localStorage.getItem(filterKey);
  return raw ? selected.parse(JSON.parse(raw)) : { board: "", tags: [] };
}
export function matches(filter: Selection, board: string, tags: string[]) {
  return (
    (!filter.board || filter.board === board) &&
    filter.tags.every((tag) => tags.includes(tag))
  );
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
  categories,
  tags,
  saved,
  onSave,
}: LibraryControls & {
  categories: string[];
  tags: string[];
  saved: boolean;
  onSave: () => void;
}) {
  const links = reports.filter((r) => matches(selection, r.board, r.tags));
  return (
    <div className="bi-library">
      <div className="bi-filters">
        <Choice
          name="カテゴリー"
          value={selection.board}
          choices={[["", "すべて"], ...categories.map((n) => [n, n] as const)]}
          onChange={(board) => select({ board, tags: [] })}
        />
        <div className="bi-tags" role="group" aria-label="タグで絞り込み">
          {tags.map((tag) => {
            const active = selection.tags.includes(tag);
            return (
              <button
                key={tag}
                aria-pressed={active}
                onClick={() =>
                  select({
                    ...selection,
                    tags: active
                      ? selection.tags.filter((t) => t !== tag)
                      : [...selection.tags, tag],
                  })
                }
              >
                #{tag}
              </button>
            );
          })}
        </div>
        {(!saved || selection.board || selection.tags.length > 0) && (
          <div className="bi-actions">
            <button
              disabled={!selection.board && !selection.tags.length}
              onClick={() => select({ board: "", tags: [] })}
            >
              すべて解除
            </button>
            <button
              disabled={saved}
              onClick={() => {
                localStorage.setItem(filterKey, JSON.stringify(selection));
                onSave();
              }}
            >
              {saved ? "初期表示に設定済み" : "この端末の初期表示にする"}
            </button>
          </div>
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
