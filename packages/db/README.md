# D1 の変更手順

テーブルの望ましい状態は [src/schema.ts](src/schema.ts) に定義します。[Drizzle Kit](https://orm.drizzle.team/docs/drizzle-kit-generate) が前回のスナップショットとの差分を SQL に変換します。[Wrangler](https://developers.cloudflare.com/d1/reference/migrations/) は [migrations](migrations) の SQL を適用し、環境ごとの `d1_migrations` に適用履歴を記録します。Terraform はデータベース本体を管理します。

## スキーマの変更

リポジトリのルートで実行します。

1. `src/schema.ts` の Drizzle 定義を変更します。
2. `npm run migrations:generate -- --name=add_example` の末尾を変更内容に置き換えます。連番に続く名前は英小文字で始め、英小文字・数字・アンダースコアを使います。
3. SQL と `migrations/meta` の差分をレビューします。全テーブルで SQLite の `STRICT` を維持します。Drizzle Kit 0.31.11 はこの指定を生成しないため、新しいテーブルと再構築用の一時テーブルは生成された `CREATE TABLE` の末尾を `) STRICT;` にします。再構築では既存行の移し方、外部キー、旧 Worker との互換性も確認します。
4. `npm run migrations:check` と `npm run test:db` を実行します。変更箇所に対応するデータと期待値を [queries.test.ts](queries.test.ts) に追加します。
5. `npm run migrations:list` でローカルの未適用分を確認し、`npm run migrate:local` で適用します。再び一覧を確認し、スキーマ、SQL、生成履歴を一緒にコミットします。

`0004_monitor.sql` までが既存 DB の基準です。`0004_snapshot.json` はその時点の 7 テーブルをまとめたものです。新規 DB には 0001 から適用します。既存 DB では適用済みのファイル名を維持し、0005 以降の未適用分だけを実行します。`drizzle-kit push` は使用しません。

## クエリと検査

アプリは `@business-console/db` の公開関数を呼びます。Drizzle がスキーマから列名・型・NULL 許容を推論します。JSON の型指定は実行時の検証を行わないため、外部入力は契約スキーマで検証します。

[投稿の一括保存](src/publications.ts) は [D1 のバインド変数上限](https://developers.cloudflare.com/d1/platform/limits/) を超えずに親子を同時に保存するため、JSON をバインドした 2 文を同じ D1 バッチで実行します。取得時の JSON 集約も SQL 式を使い、集約結果を Zod で検証します。

- `npm run migrations:check` は定義と生成履歴の照合に加え、空の SQLite に全 SQL を適用し、定義から作った別の DB と列、主キー、外部キー、インデックスなどを比較します。PR では既存 SQL と生成履歴の書き換えも検査します。
- `npm run test:db` は Miniflare のローカル D1 に SQL を適用し、空の DB と 0004 時点のデータを入れた DB で実際のクエリを検査します。
- `npm run check` は両検査、型検査、lint、Worker テストを実行します。CI のブラウザテストは Wrangler でローカル D1 を作成します。

適用履歴は `npx wrangler d1 execute business-console --local --command "SELECT name, applied_at FROM d1_migrations ORDER BY id"` で確認できます。

## 本番への反映

[GitHub Actions](../../.github/workflows/deploy.yml) が main の検査後に [deploy.sh](../../scripts/deploy.sh) を実行します。Terraform の出力から本番 DB の ID を設定し、先に新しい Worker をアップロードします。[差分判定](../../scripts/deploy-changes.sh)で D1 更新を選択した場合は、Wrangler で未適用の SQL を順番に実行します。SQL の適用に失敗した場合はトラフィックを切り替えません。

配信に失敗した場合も適用済みの SQL は残ります。以前の Worker が動作する変更を先に入れ、不要な列の削除は参照をなくした後の別のリリースで行います。適用済みの変更を訂正する場合も新しい SQL を追加します。
