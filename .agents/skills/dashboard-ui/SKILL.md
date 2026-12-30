---
name: dashboard-ui
description: ダッシュボードの画面や表を変更し、Storybook と Playwright で表示、操作、画面遷移を検証するときに使う。
---

# 表示部品と画面を検証する

[画面の入口](../../../apps/web/main.tsx)で対象のパスとデータ源を確認する。通常表示と CSV のタブ内確認では同じパスでも表示対象が変わる。

## 部品の確認

共通部品は [components](../../../apps/web/components)、集計や画面固有の部品は [features](../../../apps/web/features) に置く。隣の `*.stories.tsx` から [共通の preview](../../../apps/web/.storybook/preview.tsx) を使う。

- 変更前の問題が見える架空の値を用意する。たとえば比較表では、同値、片方の週だけにある行、長いパスを使い分ける。
- 操作によって表示が変わる場合は、[並べ替えの例](../../../apps/web/features/sites/WeeklyGameTable.stories.tsx)のように状態を更新し、操作後に利用者が読める値や選択状態を検査する。
- `npm run storybook` でライトとダークを見比べ、`npm run storybook:test` で操作とアクセシビリティを検査する。

## 画面の確認

URL、履歴、保存、認証に関わる操作は `npm run build && npm run e2e` で確かめる。個別に実行する場合は `npm run e2e -- tests/weeklyGames.spec.ts` のように対象を指定する。

表の固定やスクロールを変更したときは、[週間比較のテスト](../../../tests/weeklyGames.spec.ts)を参考に狭い画面と広い画面で確認する。横スクロール中の行と列の対応、キーボードのフォーカス、固定行が表示領域を超えたときの末尾の操作を確認する。
