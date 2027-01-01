# Cloudflare の通信集計を BigQuery に同期する

この Worker は公開ルートを持たない。管理画面とは別に配信する。対象は 1 ホストで、東京の既存データセットにある 7 表を更新する。[集計定義](reports.json) の列名と書き込み先のスキーマをそろえる。時刻は UTC で保存し、日付の境界は日本時間で決める。

## 更新範囲

- 毎時 04・19・34・49 分に、直前の 15 分境界までの 1 時間を再取得する。00:19 の実行なら前日 23:15 以上、当日 00:15 未満。
- 毎日 02:09 に前日までの 3 日間を新しい順に 1 時間ずつ補正する。実行中に日付が変わっても予定時刻から対象を決める。
- HTML は外部の GET に対して HTML を 200 で返した件数。全通信と HTML の総数にはそれぞれ minute_traffic と minute_html を使う。内訳にはサンプリングによる差があり、訪問数は人数と異なる。

Cloudflare の応答が 10,000 行に達したら区間を分割する。1 分でも上限に達した場合は不完全な値を反映せず失敗する。読み込み先は試行ごとに独立した作業表で、7 表がそろった時間だけを 1 トランザクションで置換する。書き込み件数が一致しないときは全表をロールバックする。作業表は確定後に削除し、失敗時も作成から 6 時間で失効する。

## 権限と配信

[Terraform](../../infra/terraform/traffic-sync/main.tf) は管理画面の state と分離する。既存の同期用 state と project・dataset の変数を指定し、計画を確認してから適用する。別の空の state で同じサービスアカウントを再作成しない。実行用の鍵は Terraform に渡さない。

Worker の SYNC_CONFIG は JSON 文字列。zone はゾーン ID、host は対象ホスト、token は対象ゾーンの Analytics 読み取り専用トークン。project と dataset は Terraform と同じ値、email と key は同期用サービスアカウントのメールアドレスと PEM 秘密鍵を使う。初回はリポジトリ外の JSON ファイルから Wrangler の --secrets-file で登録する。更新時はこのディレクトリから次のコマンドを実行する。

```sh
node --test sync.test.js
../../node_modules/.bin/wrangler deploy
../../node_modules/.bin/wrangler workflows instances describe business-console-traffic-sync latest
```

## 障害時

実行履歴のステップ名に対象の開始時刻とテーブル名が残る。各ステップは初回の失敗後に最大 3 回再試行する。publish が完了し release だけ失敗した場合はデータの入れ替えが済んでいる。途中で終了した日次補正では、残りの古い区間は未処理になる。

過去の実行をやり直す場合は対象の予定時刻を Unix ミリ秒で指定する。Cloudflare に履歴が残る期間に限り、通常は daily を false、日次補正は true にする。

```sh
../../node_modules/.bin/wrangler workflows trigger business-console-traffic-sync "{\"time\":${SCHEDULED_MS},\"daily\":false}"
```
