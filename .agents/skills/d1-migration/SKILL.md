---
name: d1-migration
description: D1 のテーブルや列を変更するときに、Drizzle の SQL 生成、既存データの移行、旧 Worker との互換性を検証する。
---

# D1 の移行を検証する

[変更手順](../../../packages/db/README.md)を開き、[スキーマ](../../../packages/db/src/schema.ts)と利用中のクエリを照合する。アカウントの追加なら、サービスと ID を変えて既存の行構造で表せるかを先に確認する。

## 配信順を決める

SQL が適用された直後も旧 Worker が読み書きする。列の改名や削除、必須列の追加では、旧版の SELECT と INSERT が新しい定義で通るかを確認する。互換性を保てない場合は、追加とデータ移行、参照の切り替え、旧列の削除を別の配信に分ける。

## 既存行で検査する

1. 手順書に沿って SQL と生成履歴を追加する。再構築するテーブルの `INSERT ... SELECT` でキー、NULL、以前の JSON がどう移るかを追う。
2. [D1 の回帰テスト](../../../packages/db/queries.test.ts)に変更前の行を入れる。残りの SQL を適用し、実際の公開関数で行を読んで更新する。新規 DB の検査だけでは移行時の欠落を見つけられない。
3. `MIGRATION_BASE=origin/main npm run migrations:check` と `npm run test:db` を実行する。検査対象の PR が main 以外を基準にする場合は比較元を合わせる。

失敗時は適用履歴と稼働中の Worker の版を分けて調べる。SQL がすでに適用されていれば、新しいマイグレーションで修正する。
