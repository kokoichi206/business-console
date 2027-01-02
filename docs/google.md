# Google 連携の設定

ゲームとサイトの GA4 にはサービスアカウントを使います。YouTube と AdSense は管理画面から運営者本人が Google にログインして接続します。どちらも閲覧権限だけを使います。

## GA4 の取得先を追加する

1. Google Cloud で Google Analytics Data API を有効にします。
2. 対象の GA4 プロパティに専用サービスアカウントを閲覧者として追加します。コストと収益の閲覧に制限は付けません。集計の基準は `Asia/Tokyo` です。各プロパティのタイムゾーンを確認してください。
3. Worker の Secret `ANALYTICS` に、[設定スキーマ](../apps/api/analytics.ts)に合う JSON を登録します。

ゲームだけなら、サービスアカウントの鍵ファイルをリポジトリの外に置き、`SERVICE_ACCOUNT_FILE` にそのパスを設定します。`GA_PROPERTY_ID` には数字のプロパティ ID、`GAME_HOST` にはホスト名を設定します。

```sh
jq -c --arg property "$GA_PROPERTY_ID" --arg host "$GAME_HOST" \
  '{property:$property,host:$host,email:.client_email,key:.private_key}' \
  "$SERVICE_ACCOUNT_FILE" |
  npx wrangler secret put ANALYTICS --name business-console
```

このコマンドは Secret 全体を置き換えます。すでにサイトや監視を設定している場合は、次の項目を含めた JSON を渡してください。鍵を更新したら、画面で取得日時が進んだことを確認してから旧鍵を失効させます。

| 追加する項目 | 設定する値 |
| --- | --- |
| `sites.blog` と `sites.shop` | それぞれに `property` と `host` を持つオブジェクト。商品別の集計には `shop` を使用 |
| `monitor.start` | ゲームの集計開始日を日本時間の `YYYY-MM-DD` で指定 |
| `monitor.booth` | `property`、`host`、集計開始日 `start`、無料版と有料版の商品 ID `free` と `paid` |

`sites` と `monitor` はそれぞれ省略できます。設定する場合は項目ごとに表の値をすべて文字列で指定し、追加先のプロパティにも閲覧権限を付けます。[監視結果の読み方](agent.md)も参照してください。

<details>
<summary>サイトと監視も含めて登録する例</summary>

各プロパティの ID とホスト名、集計開始日、商品 ID を環境変数に設定してから実行します。ゲームだけの場合と同じ鍵ファイルを使います。

```sh
jq -c --arg property "$GA_PROPERTY_ID" --arg host "$GAME_HOST" \
  --arg blog "$BLOG_PROPERTY_ID" --arg blogHost "$BLOG_HOST" \
  --arg shop "$SHOP_PROPERTY_ID" --arg shopHost "$SHOP_HOST" \
  '{property:$property,host:$host,email:.client_email,key:.private_key,
    monitor:{start:env.GAME_START,booth:{property:env.BOOTH_PROPERTY_ID,host:env.BOOTH_HOST,start:env.BOOTH_START,free:env.FREE_ITEM_ID,paid:env.PAID_ITEM_ID}},
    sites:{blog:{property:$blog,host:$blogHost},shop:{property:$shop,host:$shopHost}}}' "$SERVICE_ACCOUNT_FILE" |
  npx wrangler secret put ANALYTICS --name business-console
```

</details>

## YouTube と AdSense を接続する

1. Google Cloud で YouTube Data API v3、YouTube Analytics API、AdSense Management API を有効にします。ウェブアプリケーションの OAuth クライアントに、本番オリジンの `/api/google/callback` をリダイレクト URI として登録します。外部アプリのテストモードでは、これらの API へのアクセスに使う[更新用トークンは 7 日で失効します](https://developers.google.com/identity/protocols/oauth2#expiration)。
2. リポジトリ外の JSON ファイルに `clientId`、`clientSecret`、`key` を用意します。`key` は暗号学的乱数 32 バイトを Base64URL で表した文字列です。変更すると、既存の接続先すべてで再認可が必要になります。
3. ファイルのパスを `GOOGLE_OAUTH_FILE` に設定し、標準入力から登録します。

```sh
npx wrangler secret put GOOGLE_OAUTH --name business-console < "$GOOGLE_OAUTH_FILE"
```

「設定」の「連携」でサービスを選び、Google の画面で閲覧を許可します。表示名と ID を照合して「接続する」を押します。複数のチャンネルを使う場合はチャンネルごとに追加します。

サービスとチャンネル ID またはパブリッシャー ID の組で[接続先を区別](../packages/db/src/google.ts)します。同じ ID を選び直すと、以前の集計を消して再取得します。解除する場合は[保存と削除の範囲](../PRIVACY.md)を確認してください。

## 更新が遅いとき

[定期実行](../apps/api/index.ts)と手動更新では、次の範囲を取得します。

| 対象 | 定期実行 | 取得する範囲 |
| --- | --- | --- |
| [ゲームの開始速報](../apps/api/realtimeStarts.ts) | ゲーム画面の表示時と再表示時。表示中は 1 分ごと | プロパティ全体の直近 30 分を 1 分単位で取得。手動更新も可能。D1 には保存しない |
| ゲームの開始回数 | 毎時 17 分 | 当日を含む 28 日分。直近 4 日を毎回取り直し、古い日を最大 5 日ずつ補完 |
| サイトのイベント | 毎時 17 分 | 当日を含む 28 日分をホストごとに取得 |
| [ゲームの時間比較](../apps/api/gameIntervals.ts) | 要求時のみ | 30 分・1 時間は直前の区間を表示し、次の区間では同じ分数の途中経過を比較。「未確定値を含む」をオフにすると通常集計のみ。日別は日本時間の昨日と一昨日を比較。集計結果は D1 に保存しない |
| [固定したゲームの推移](../apps/api/gameTrend.ts) | 固定行があるときに要求 | 選んだイベントのパス別の履歴。最新の 2 区間には表の値を使用し、それより前の履歴は D1 に保存しない |
| GA4 の週間比較 | 毎時 17 分 | 昨日までの 7 日間とその前の 7 日間 |
| YouTube と AdSense | UTC の 0 時・6 時・12 時・18 時の各 37 分 | 各サービスの昨日までの 28 日分。接続時にも取得 |

ゲームの取得では、しきい値やサンプリングによる欠測、日別データの 300,000 バイト超過、通信失敗があった日の前回値を残します。サイトと週間比較は集計対象ごとに、YouTube と AdSense は接続先ごとに前回の成功分を残します。画面の取得日時と[比較対象の期間](metrics.md)を分けて確認してください。

## 日別の利用者を保存する

[毎時 55 分と本人の更新操作](../apps/api/audience.ts)で、ゲームのホストに記録がある日を調べます。初回から未保存の日と日付の開始から 4 日経過した後にまだ取得していない日を、新しい順に 1 回 9 日まで取り込みます。直近の集計が後で変わるため、同じ日を繰り返し更新します。過去分の取り込みも次回以降に続きます。

D1 の `audience_days` はプロパティとホストと日本時間の日付がキーです。日別の新規・再訪別の人数、サイト全体と全ゲームの人数、パスごとの開始人数と [再プレイ率](metrics.md#ゲームの利用者は何日後に戻ったか)に必要な 2 日間の人数を保存します。不完全なレポートやエラーではその回を書き込まず、保存済みの日は自動削除しません。

## ゲーム別の速報を保存する

[5 分ごとの定期処理](../apps/api/index.ts)で、ゲーム用の GA4 プロパティから現在の分を除く直近 29 分のページ表示回数とアクティブユーザー数をタイトル別・分別に取得します。[取得結果](../apps/api/gameMinutes.ts)は D1 の `monitor_samples` に 48 時間保持します。監視用の直近 30 分の合計とは保存先のキーを分けています。隣り合う取得結果は時間帯が重なるため、合計できません。


[表の集計](../apps/api/livePages.ts)では、画面の取得時にも直近 29 分と重なる区間を取り直します。速報のタイトルは、当日とその前の 7 日間の通常集計で対象ホストの 1 パスにだけ対応する場合に使います。新規公開などで対応が未判明の場合、複数のパスや別ホストでも同じタイトルがある場合は除外します。前回の取得と重複した分には、後の取得結果を使います。
