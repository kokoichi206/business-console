# Business Console

公開記録と実績を照合する個人用ダッシュボードです。Web と Hono API は同じ Worker に置き、本人の Cloudflare Access と読み取り専用のエージェント用 Access を分離します。

## ローカルでの確認

Node.js 24 と Terraform 1.17.2 を使用します。

```sh
npm ci
npm run check
npm run build
npx playwright install chromium
npm run e2e
terraform -chdir=infra init -backend=false
terraform -chdir=infra validate
```

テスト用の認証は tests/local.ts のローカルサーバーに限定しています。本番のエントリーポイントは apps/api/index.ts です。

## 取り込み

「全件をこのタブで確認」を選ぶと、取り込み候補をサーバーに送信せずに表示できます。「確認を終了」でタブ内の確認データを消去します。

「取り込み」で公開記録と実績の CSV を同時に選択します。公開済みの投稿だけを選び、送信前にアカウントと公開 URL を確認します。媒体と投稿 ID が同じ記録は更新されます。観測値は指標、単位、観測日時ごとに保存します。台帳から行が消えても削除しません。本文や備考は送信しません。

CSV のゲーム集計には日本時間の当日分の level_start イベント数を使います。備考の先頭でゲームのパスが句点で区切られている行が対象です。各ゲームの最終観測を起点に同日内の最初と最後の差を表示します。集計はタブの sessionStorage にだけ保存し、次のゲーム集計で置き換えます。対象のタブを閉じると破棄されます。

## GA4 の接続とゲーム実績

Google Analytics Data API を有効にし、対象プロパティに専用サービスアカウントを閲覧者として追加します。コストと収益の閲覧に制限は付けません。ゲームの取得対象は開始イベントのみです。プロパティのタイムゾーンは Asia/Tokyo に設定されていることが前提です。

Worker の Secret `ANALYTICS` に次の JSON を設定します。鍵ファイルはリポジトリの外に保管し、値をコマンドの引数やログに出さないでください。鍵の更新時も同じ手順で設定し、取得を確認してから旧鍵を失効させます。

```sh
jq -c --arg property "$GA_PROPERTY_ID" --arg host "$GAME_HOST" \
  --arg blog "$BLOG_PROPERTY_ID" --arg blogHost "$BLOG_HOST" \
  --arg shop "$SHOP_PROPERTY_ID" --arg shopHost "$SHOP_HOST" \
  '{property:$property,host:$host,email:.client_email,key:.private_key,
    sites:{blog:{property:$blog,host:$blogHost},shop:{property:$shop,host:$shopHost}}}' "$SERVICE_ACCOUNT_FILE" |
  npx wrangler secret put ANALYTICS --name business-console
```

毎時 17 分またはゲームの「更新」で当日を含む 28 日分を分割して取得します。毎回直近 4 日を再取得し、古い日を最大 5 日ずつ補います。しきい値やサンプリングによる欠測、日別 JSON の 300,000 バイト超過、通信失敗時にはその日の前回値を保持します。管理画面には本人だけがアクセスでき、エージェントには GA4 の実績も鍵も渡しません。

集計対象は指定ホストのゲームパスで記録した `level_start` の回数です。同じプレイヤーの複数回の開始も含みます。流入経路はセッションのデフォルト チャネル グループです。直近の比較は取得時点から 6 時間前の正時までで前期間と比べられる最新の期間を優先します。比較可能な期間がなければ、取得済みの最新の期間だけを表示します。遅れて反映されるイベントにより値が変わります。公開後の比較には各ゲームの公開日時を日本時間で登録してください。期間が揃わない場合は数値を表示しません。

## サイトのイベント

はてなブログとひとり素材店の各プロパティにも同じサービスアカウントを閲覧者として登録します。ゲームだけで運用する場合は Secret 内の `sites` を省略できます。

毎時 17 分とサイトの「更新」で、各ホストの当日を含む 28 日分のイベント回数を日別に取得します。失敗したサイトでは前回の取得分を保持します。全体と `/sites` で当日・7 日・28 日の表示を選べます。商品選択はクリックごとに計測されます。購入数や人数は集計しません。

## デプロイ

初回は非公開の R2 バケット business-console-tfstate を作成します。GitHub の production 環境は main だけに許可し、次の Secrets を設定します。

- CLOUDFLARE_ACCOUNT_ID と CLOUDFLARE_API_TOKEN で Workers、D1、Access のアプリとポリシー、サービス用トークン、対象ゾーンのルートを管理します。
- R2_KEY_ID と R2_SECRET は状態ファイルとロックの読み書きに使います。
- HOSTNAME_CONSOLE はホスト名、ACCESS_TEAM は Access のチームドメイン、OWNER_EMAIL は本人だけに許可するメールアドレスです。

main の検査後に Terraform を適用し、D1 のマイグレーション、Web と API の配信、未認証時の転送と稼働中のリビジョンの確認を順に行います。削除を含むプランは適用しません。デプロイ後は本人としてログインし、全体と取り込み画面を確認します。

## エージェント

ローカルの MCP クライアントから node apps/agent/index.ts を標準入出力で起動します。CONSOLE_HOST にホスト名、CONSOLE_CLIENT_ID と CONSOLE_CLIENT_SECRET に専用のサービス資格を設定します。Terraform の client_id と client_secret は秘密情報として扱い、ログやリポジトリに残しません。list_targets、get_metrics、get_sync_status だけを提供します。get_metrics は指定した媒体と対象について観測日時が新しい順に 100 件を返します。
