# D1 の変更手順

テーブル定義の正本は [migrations](./migrations) の SQL です。[wrangler.json](../../wrangler.json) の `migrations_dir` がこのディレクトリを指します。Terraform は D1 データベース本体を管理し、Wrangler が各環境の `d1_migrations` に適用済みのファイル名と日時を記録します。

## ローカルでの変更

リポジトリのルートで実行します。

1. `npm run migrations:list` でローカルの未適用分を確認します。
2. `npx wrangler d1 migrations create business-console add_example` の末尾を変更内容に置き換えて実行し、生成された SQL を編集します。ファイル名は 4 桁の連番と英小文字・数字・アンダースコアで構成します。取り込み済みのファイルは変更しません。
3. `npm run migrations:check` で連番と命名を確認します。PR ではベースとの差分から既存ファイルの変更と削除も検出します。
4. `npm run migrate:local` で既存のローカル DB に適用し、再度 `npm run migrations:list` で残りを確認します。
5. `npm run check` と `npm run build`、`npm run e2e` で Worker と画面を検証します。CI のブラウザテストでは空のローカル D1 から全件を適用します。

適用履歴は `npx wrangler d1 execute business-console --local --command "SELECT name, applied_at FROM d1_migrations ORDER BY id"` で確認できます。

## 本番への反映

[GitHub Actions](../../.github/workflows/release.yml) が main の検査後に [release.sh](../../scripts/release.sh) を実行します。Terraform の出力から本番 DB の ID を設定し、Wrangler で未適用の SQL を順番に実行した後に Worker を配信します。SQL の適用に失敗した場合は配信に進みません。

配信に失敗した場合も適用済みの SQL は残ります。以前の Worker が動作する変更を先に入れ、不要な列の削除は参照をなくした後の別のリリースで行います。適用済みの変更を訂正する場合も新しい SQL を追加します。
