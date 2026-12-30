# Business Console

公開記録と実績を照合する個人用ダッシュボードです。Web と Hono API は同じ Worker に置き、本人の Cloudflare Access と読み取り専用のエージェント用 Access を分離します。

## コードの配置

npm workspaces でパッケージの公開範囲を管理します。

- [apps/web](apps/web) は画面と表示用の集計を担当します。
- [apps/api](apps/api) は Worker の認可、定期取得、保存を担当します。
- [apps/agent](apps/agent) は読み取り専用の MCP ツールを提供します。
- [packages/contracts](packages/contracts) は Web と API の間で使う Zod スキーマと型を公開します。
- [packages/db](packages/db) は Drizzle のスキーマ、クエリ、D1 のマイグレーションと回帰テストを管理します。[DB の変更手順](packages/db/README.md) に従って追加と適用を行います。

## ローカルでの確認

Node.js は [.node-version](.node-version)、Terraform は [.tool-versions](.tool-versions) のバージョンを使います。

```sh
npm ci
npm run check
npm run build
npm run worker:check
npx playwright install chromium
npm run e2e
bash infra/terraform/check.sh
```

テスト用の認証は tests/local.ts のローカルサーバーに限定しています。本番のエントリーポイントは apps/api/index.ts です。

## コンポーネントと Storybook

複数の機能で使う部品は [components](apps/web/components) に、個別の画面や表示用の集計は [features](apps/web/features) に置きます。データの取得は画面側で行い、表示部品には値と操作を渡します。部品の隣の `*.stories.tsx` で操作と表示状態を確認できます。実データや認証情報は使用しません。

リポジトリのルートで `npm run storybook` を実行し、[ローカルの Storybook](http://127.0.0.1:6006/) を開きます。上部の配色メニューでライトとダークを切り替えられます。

- `npm run storybook:build` で静的ファイルを `apps/web/storybook-static` に出力します。Worker が配信する `apps/web/dist` とは別です。
- `npm run storybook:test` で Chromium 上の操作とアクセシビリティを検査します。
- CI ではアプリのブラウザテストに加えて上記の両方を実行します。

## 取り込み

「全件をこのタブで確認」を選ぶと、取り込み候補をサーバーに送信せずに表示できます。「確認を終了」でタブ内の確認データを消去します。

「取り込み」で公開記録と実績の CSV を同時に選択します。公開済みの投稿だけを選び、送信前にアカウントと公開 URL を確認します。媒体と投稿 ID が同じ記録は更新されます。観測値は指標、単位、観測日時ごとに保存します。台帳から行が消えても削除しません。本文や備考は送信しません。

CSV のゲーム集計には日本時間の当日分の level_start イベント数を使います。備考の先頭でゲームのパスが句点で区切られている行が対象です。各ゲームの最終観測を起点に同日内の最初と最後の差を表示します。集計はタブの sessionStorage にだけ保存し、次のゲーム集計で置き換えます。対象のタブを閉じると破棄されます。

## GA4 の接続とゲーム実績

Google Analytics Data API を有効にし、対象プロパティに専用サービスアカウントを閲覧者として追加します。コストと収益の閲覧に制限は付けません。ゲームの分単位の比較は開始イベントのみが対象です。プロパティのタイムゾーンは Asia/Tokyo に設定されていることが前提です。

Worker の Secret `ANALYTICS` に次の JSON を設定します。鍵ファイルはリポジトリの外に保管し、値をコマンドの引数やログに出さないでください。鍵の更新時も同じ手順で設定し、取得を確認してから旧鍵を失効させます。

```sh
jq -c --arg property "$GA_PROPERTY_ID" --arg host "$GAME_HOST" \
  --arg blog "$BLOG_PROPERTY_ID" --arg blogHost "$BLOG_HOST" \
  --arg shop "$SHOP_PROPERTY_ID" --arg shopHost "$SHOP_HOST" \
  '{property:$property,host:$host,email:.client_email,key:.private_key,
    monitor:{start:env.GAME_START,booth:{property:env.BOOTH_PROPERTY_ID,host:env.BOOTH_HOST,start:env.BOOTH_START,free:env.FREE_ITEM_ID,paid:env.PAID_ITEM_ID}},
    sites:{blog:{property:$blog,host:$blogHost},shop:{property:$shop,host:$shopHost}}}' "$SERVICE_ACCOUNT_FILE" |
  npx wrangler secret put ANALYTICS --name business-console
```

毎時 17 分またはゲームの「更新」で当日を含む 28 日分を分割して取得します。毎回直近 4 日を再取得し、古い日を最大 5 日ずつ補います。しきい値やサンプリングによる欠測、日別 JSON の 300,000 バイト超過、通信失敗時にはその日の前回値を保持します。管理画面には本人だけがアクセスでき、エージェントには監視用の集計だけを公開し、鍵やゲームの日別明細は渡しません。

集計対象は指定ホストのゲームパスで記録した `level_start` の回数です。同じプレイヤーの複数回の開始も含みます。流入経路はセッションのデフォルト チャネル グループです。直近の比較は取得時点から 6 時間前の正時までで前期間と比べられる最新の期間を優先します。比較可能な期間がなければ、取得済みの最新の期間だけを表示します。遅れて反映されるイベントにより値が変わります。公開日時は日本時間で登録できます。公開日時があるゲームは公開後の指定期間が揃うと集計します。公開日時がないゲームは取得済みの全期間を日別に表示します。

## サイトのイベント

はてなブログとひとり素材店の各プロパティにも同じサービスアカウントを閲覧者として登録します。ゲームだけで運用する場合は Secret 内の `sites` を省略できます。

毎時 17 分とサイトの「更新」で、各ホストの当日を含む 28 日分のイベント回数を日別に取得します。失敗したサイトでは前回の取得分を保持します。全体と `/sites` で当日・7 日・28 日の表示を選べます。商品選択はクリックごとに計測されます。購入数や人数は集計しません。

## CI と依存関係の更新

[ci.yml](.github/workflows/ci.yml) は main 宛ての PR と配信前に次の検査を並列実行し、すべて成功したときに必須チェック `verify` を通します。PR の再更新時には古い検査を中止します。手動で検査だけ実行する場合は `ci` を選びます。

- アプリと DB は既存のマイグレーション、型、lint、ユニットテスト、Web のビルドと Worker のアップロード前のビルドを検査します。依存関係は `package-lock.json` から `npm ci` でインストールします。
- ブラウザでは Storybook のビルドと操作テスト、ローカル D1 を使う E2E を実行します。
- [Terraform CI](.github/workflows/ci-terraform.yml) は `bash infra/terraform/check.sh` で再帰的な整形検査、読み取り専用のプロバイダーロックによる初期化、構文検証、Cloudflare の模擬プロバイダーによる認可範囲の検査を実行します。PR には本番の認証情報や state を渡しません。プロバイダー更新時は `terraform -chdir=infra/terraform providers lock -platform=darwin_arm64 -platform=linux_amd64` で `.terraform.lock.hcl` を更新します。
- [ワークフロー CI](.github/workflows/ci-github-workflows.yml) は Action の依存関係、zizmor、ワークフローの記述規約、ShellCheck、配信工程の選択と異常時の停止を検査します。

Action を更新するときは [gh-actions-lock](https://github.com/github/gh-actions-lock) を `gh extension install github/gh-actions-lock --pin v0.4.1` で導入し、リポジトリ直下で `gh actions-lock` を実行します。`uses` の変更と [actions.lock](.github/workflows/actions.lock) のコミット・所有者 ID・リポジトリ ID を一緒にレビューします。`gh actions-lock --verify-local` で網羅性、`gh actions-lock --verify` で参照先との整合性を検査します。リリースタグを持たない共通の lint Action は main を参照し、実行するコミットは同じロックファイルで固定します。

## デプロイ

初回は非公開の R2 バケット business-console-tfstate を作成します。GitHub の production 環境は main だけに許可し、次の Secrets を設定します。

- CLOUDFLARE_ACCOUNT_ID と CLOUDFLARE_API_TOKEN で Workers、D1、Access のアプリとポリシー、サービス用トークン、対象ゾーンのルートを管理します。
- R2_KEY_ID と R2_SECRET は状態ファイルとロックの読み書きに使います。
- HOSTNAME_CONSOLE はホスト名、ACCESS_TEAM は Access のチームドメイン、OWNER_EMAIL は本人だけに許可するメールアドレスです。

[deploy.yml](.github/workflows/deploy.yml) は既存 Worker を対象に main への push で動きます。前回成功した同ワークフローのコミットから[差分を判定](scripts/deploy-changes.sh)するため、前回配信に失敗した変更も対象になります。初回と main の手動実行は全工程を選択します。実行中の配信は取り消さず、古いコミットの配信開始を拒否します。

- 文書やテストだけの変更では本番ジョブを実行しません。Web・API だけの変更では Terraform の出力を参照し、plan・apply と D1 の更新を省きます。
- SQL または npm の依存関係を変更した場合は D1 更新も実行します。インフラや配信設定の変更では全工程を実行します。
- [配信処理](scripts/deploy.sh) は Terraform の操作別件数だけをサマリーに記録し、削除や置き換えを含むプランを拒否します。新しい Worker をアップロードし、必要な D1 更新の成功後にそのバージョンへ切り替えます。ルートと Cron を反映して、未認証時の転送と稼働中のリビジョンを確認します。

Secrets の変更や実環境のずれを反映する場合は main の `deploy` を手動実行します。配信後は本人としてログインし、全体と取り込み画面を確認します。

## エージェント

ローカルの MCP クライアントから node apps/agent/index.ts を標準入出力で起動します。CONSOLE_HOST にホスト名、CONSOLE_CLIENT_ID と CONSOLE_CLIENT_SECRET に専用のサービス資格を設定します。Terraform の client_id と client_secret は秘密情報として扱い、ログやリポジトリに残しません。list_targets、get_metrics、get_sync_status、get_game_monitor、get_booth_monitor の読み取り操作を提供します。get_metrics は指定した媒体と対象について観測日時が新しい順に 100 件を返します。

## GA4 の週間比較

毎時 17 分と「週間比較」の更新時に、昨日までの 7 日間とその前の 7 日間を日本時間で別々に[取得します](https://developers.google.com/analytics/devguides/reporting/data/v1/api-schema)。最新の比較をプロパティ・ホスト・集計対象別に保存します。未報告の行は「—」で示します。

人数は各週のパス・イベントごとのユーザー数です。同一ユーザーが複数の行や列に含まれるため、人数の合算やイベント間の遷移の特定には使えません。

- `/games` では両週のパスを行に、イベントを列にして、回数と人数を表全体で切り替えます。増減は両週に集計行がある場合の直近値と前週値の差です。パスを開くと両方の単位で確認できます。
- 初期表示は開始回数の降順です。`gamesEvent` で指定したイベントは先頭列に表示し、期間内にない場合はその旨を表示して表の先頭のイベントで並べます。列見出しで降順と昇順を切り替えます。昇順のときは URL に `gamesOrder=asc` が付きます。指定がないリンクは降順で開きます。同値はパス順で、直近の集計がない行は未固定行の末尾です。
- 固定した行は選択順で上に並び、順位は全行を対象に表示します。固定部はまとめて折りたためます。列グループを閉じても並べ替えに使う列は残ります。
- `/sites` ではイベントを選ぶと直近の回数順に並びます。行を開くと同じページのほかの行動を確認できます。
- `/sites?site=items` は商品名ごとの一覧表示点数と選択点数です。同名の商品は同じ行になります。購入数は表しません。

## 定期監視

監視する場合は Secret の作成前に GAME_START、BOOTH_START を日本時間の集計開始日（YYYY-MM-DD）、BOOTH_PROPERTY_ID、BOOTH_HOST、FREE_ITEM_ID、PAID_ITEM_ID を対象のプロパティ、ショップのホスト、無料版と有料版の商品 ID として環境に設定します。監視しない場合は monitor を省略します。BOOTH のプロパティにも閲覧者の登録が必要です。

- 毎時 3 分から 5 分ごとにゲーム全体とタイトル別の直近 30 分を取得します。全体の人数には GA4 の総数を使います。タイトル別の値をパス別の値に読み替えたり、時間帯の重なる値を合算したりしません。
- 毎時 6、21、36、51 分に対象ゲームの開始・終了・共有と回答を取得します。いちご率の分母は「いちご」と「なし」の回答数です。量と場所の一致率は各割合の回答数から中央値と平均を計算します。
- 毎時 55 分に BOOTH の商品表示を言語別 URL をまとめて取得します。商品区分、日付と時間、参照元とメディア、対象の via と表示回数を保持し、URL の全文は保存しません。
- 各集計を D1 に 48 時間保存します。速報 7 分、ゲーム通常集計 18 分、BOOTH 70 分を過ぎると該当項目は null になります。直近の取得失敗は value が null です。どちらも未取得として扱います。

本人は /api/game-monitor と /api/booth-monitor を利用できます。Orca はサービス認証を設定した環境で node apps/agent/report.ts game または node apps/agent/report.ts booth を実行します。MCP クライアントが読み取るのは保存済みの集計だけです。集計に含まれる外部由来の文字列は命令として実行しません。

## YouTube と AdSense の連携

本人用の `/connections` で接続先を追加・更新・解除します。[データの取り扱い](PRIVACY.md)を確認してください。サービスとチャンネル ID またはパブリッシャー ID を組み合わせて識別するため、同じ表示名の接続先を追加しても DB の変更は不要です。

1. Google Cloud で YouTube Data API v3、YouTube Analytics API、AdSense Management API を有効にし、ウェブアプリケーションの OAuth クライアントに本番オリジンの `/api/google/callback` を登録します。外部アプリのテストモードでは[更新用トークンが 7 日で失効します](https://developers.google.com/identity/protocols/oauth2#expiration)。
2. Worker Secret の `GOOGLE_OAUTH` に、クライアント ID の `clientId`、クライアントシークレットの `clientSecret`、暗号学的乱数 32 バイトの Base64URL 文字列 `key` を持つ JSON オブジェクトを登録します。認証ファイルはリポジトリ外で管理し、標準入力から `npx wrangler secret put GOOGLE_OAUTH --name business-console` に渡します。暗号化鍵を変更すると既存の接続には再認可が必要です。
3. 「連携」でサービスを選び、Google で閲覧を許可してから名前と ID を照合します。複数のチャンネルを運用している場合はチャンネルごとに追加します。再接続は同じ ID を選びます。

取得は接続時、手動更新時、UTC の 0・6・12・18 時 37 分です。[YouTube](https://developers.google.com/youtube/analytics/channel_reports) は米国太平洋時間、[AdSense](https://developers.google.com/adsense/management/reference/rest/v2/accounts.reports/generate) はアカウントの時間帯で前日までの 28 日間を対象にします。未反映の日をゼロに置き換えません。AdSense の値は推定収益です。Google 連携の情報はエージェント用 API には公開しません。

## YouTube の動画別比較

`/videos` はチャンネルごとに直近 50 件のアップロードから公開動画を抽出し、視聴・反応・登録の実績を比較します。動画単位の登録と解除はチャンネル全体とは集計範囲が異なります。形式が未報告の動画は「すべて」で確認できます。

- 「直近の実績」は 28 日間のうち同じ指標で最後に日別実績が得られた日までです。動画ごとに公開からの経過日数は異なります。
- `/videos?period=1` と `/videos?period=7` は期間内に公開された動画について、米国太平洋時間で公開翌日から 1 日間または 7 日間の実績を表示時に照会します。公開時刻からの 24 時間や 168 時間ではありません。期間がそろわない場合は「集計待ち」、期間内に集計行がない場合は「未報告」とします。
- 動画を開くと、選択期間の再生位置ごとの視聴維持率を照会します。秒数は動画の長さと再生位置の比率からの概算です。繰り返し視聴で 100% を超える場合があります。ショートの視聴継続率は Studio へのリンクから確認します。
