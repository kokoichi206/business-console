# D1 の変更手順

テーブルは [Drizzle の定義](src/schema.ts)で管理します。[Drizzle Kit](https://orm.drizzle.team/docs/drizzle-kit-generate) が直前のスナップショットとの差分を SQL に変換し、[Wrangler](https://developers.cloudflare.com/d1/reference/migrations/) が環境ごとに未適用の SQL を実行します。Terraform が作成するのはデータベース本体です。

## BI のグラフとタグ

[0010](migrations/0010_bi_tags.sql) はグラフとタグ名の組み合わせを `bi_query_tags` に保存します。複合主キーで同じグラフへの重複登録を防ぎ、逆順の索引でタグ名からグラフを検索します。最後の関連を外したタグは候補から消えます。既存のグラフにはタグがなく、旧 Worker からの登録も引き続き可能です。

## マイグレーションを追加する

コマンドはリポジトリのルートで実行します。

1. [packages/db/src/schema.ts](src/schema.ts) を編集し、`npm run migrations:generate -- --name=add_example` を実行します。`add_example` は変更内容に合わせて、英小文字から始まる英小文字・数字・アンダースコアの名前に置き換えます。
2. [生成した SQL](migrations) と [スナップショットと履歴](migrations/meta)を確認します。Drizzle Kit 0.31.11 は `STRICT` を生成しません。新規テーブルと再構築用の一時テーブルの `CREATE TABLE` を `) STRICT;` で閉じます。再構築する場合はデータの移し方と外部キーも確認します。
3. [queries.test.ts](queries.test.ts) に変更対象のデータと期待値を追加し、下のコマンドで検査します。
4. ローカルの未適用分を確認して適用します。再度一覧を確認し、定義、SQL、生成履歴を一緒にコミットします。

```sh
npm run migrations:check
npm run test:db
npm run migrations:list
npm run migrate:local
npm run migrations:list
```

`migrations:check` は全 SQL を空の SQLite に適用し、定義から作った別の DB と列、主キー、外部キー、インデックスなどを比較します。PR では既存 SQL と生成履歴の書き換えも検査します。`test:db` は Miniflare のローカル D1 で新規作成と既存データの移行を検査します。

## 生成履歴が 0004 から始まる理由

[0004_snapshot.json](migrations/meta/0004_snapshot.json) は `0004_monitor.sql` までの 7 テーブルをまとめた最初のスナップショットです。新規 DB には 0001 から順に適用します。既存 DB には `d1_migrations` に記録されていないファイルだけを適用します。過去の SQL の改名や編集、`drizzle-kit push` は行いません。

```sh
npx wrangler d1 execute business-console --local --command "SELECT name, applied_at FROM d1_migrations ORDER BY id"
```

## クエリを変更する

アプリは [`@business-console/db`](src/index.ts) の公開関数を呼びます。Drizzle が JSON の型を推論しても保存内容は検証されないため、取得した JSON は契約スキーマで検証します。

[投稿の一括保存](src/publications.ts) は JSON をバインドした 2 文を同じ D1 バッチで実行します。これで [D1 のバインド変数上限](https://developers.cloudflare.com/d1/platform/limits/)に収めながら、観測値の保存に失敗した場合に投稿だけが残るのを防ぎます。

## 投稿日時の正規化

[0007](migrations/0007_normalize_publication_times.sql) は観測日時と時刻付きの公開日時を UTC のミリ秒精度にそろえます。公開日だけの値は維持します。同じ投稿・指標・単位で同じ瞬間の観測が重なる場合は主キー制約で移行が止まります。入力元でどの値が正しいか確認し、重複を解消してから再適用します。移行開始から新しい Worker への切り替えまでは投稿の取り込みを止め、旧版で異なる表記が再登録されるのを防ぎます。

## 本番で旧 Worker が動く時間を考慮する

[本番配信](../../scripts/deploy.sh)は新しい Worker をアップロードし、[差分判定](../../scripts/deploy-changes.sh)で選んだ D1 更新が成功してからトラフィックを切り替えます。切り替えに失敗しても適用済みの SQL は残ります。

先に旧 Worker でも動く変更を入れます。列を廃止する場合はその列の参照をなくした Worker を配信し、次の配信で列を削除します。適用済みの変更を訂正する場合も新しい SQL を追加します。
