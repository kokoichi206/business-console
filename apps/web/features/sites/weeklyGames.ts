import type { Periods } from "./compareRows.ts";

const definitions = [
  [
    "基本",
    [
      ["level_start", "開始"],
      ["level_end", "終了"],
      ["page_view", "ページ表示"],
    ],
  ],
  [
    "拡散",
    [
      ["share", "共有"],
      ["invite_open", "招待の開封"],
      ["invite_share", "招待の共有"],
      ["result_share", "結果の共有"],
      ["result_reply", "結果の返信"],
      ["share_open", "共有画面の表示"],
      ["share_copy", "リンクのコピー"],
      ["share_post_click", "投稿をクリック"],
    ],
  ],
  [
    "ゲーム内行動",
    [
      ["invite_complete", "回答確定"],
      ["result_open", "結果の表示"],
      ["game_boot_attempt", "起動試行"],
      ["game_boot_failure", "起動失敗"],
      ["pwa_launch", "PWA 起動"],
    ],
  ],
  [
    "回遊",
    [
      ["recommendation_click", "おすすめを選択"],
      ["recommendation_start", "おすすめを開始"],
      ["gallery_from_header", "ヘッダーから一覧"],
      ["gallery_from_result", "結果から一覧"],
      ["scroll", "スクロール"],
      ["click", "外部クリック"],
    ],
  ],
  [
    "訪問",
    [
      ["session_start", "セッション開始"],
      ["first_visit", "初回訪問"],
      ["user_engagement", "エンゲージメント"],
    ],
  ],
] as const;

export type EventColumn = { name: string; label: string; group: string };
export function eventColumns(names: string[]) {
  const remaining = new Set(names);
  const columns: EventColumn[] = [];
  for (const [group, events] of definitions)
    for (const [name, label] of events)
      if (remaining.delete(name)) columns.push({ name, label, group });
  for (const name of remaining)
    columns.push({ name, label: name, group: "その他" });
  return columns;
}

export type PathEvents = Map<string, Map<string, Periods>>;
export function rankPaths(
  paths: PathEvents,
  event: string,
  metric: 2 | 3,
  ascending: boolean,
  pinned: string[],
) {
  const ranked = [...paths]
    .map(([path, events]) => ({
      path,
      events,
      value: events.get(event)?.recent?.[metric],
    }))
    .sort((a, b) => {
      const x = a.value,
        y = b.value;
      const difference =
        x === undefined || y === undefined
          ? Number(x === undefined) - Number(y === undefined)
          : ascending
            ? x - y
            : y - x;
      return difference || a.path.localeCompare(b.path, "ja");
    })
    .map((row, index) => ({
      ...row,
      rank: row.value === undefined ? undefined : index + 1,
    }));
  const byPath = new Map(ranked.map((row) => [row.path, row]));
  const fixed = pinned.flatMap((path) => {
    const row = byPath.get(path);
    byPath.delete(path);
    return row ? [row] : [];
  });
  return { fixed, rest: [...byPath.values()] };
}
