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

ゲームの集計には日本時間の当日分の level_start イベント数を使います。備考の先頭でゲームのパスが句点で区切られている行が対象です。各ゲームの最終観測を起点に同日内の最初と最後の差を表示します。集計はタブの sessionStorage にだけ保存し、次のゲーム集計で置き換えます。対象のタブを閉じると破棄されます。

## デプロイ

初回は非公開の R2 バケット business-console-tfstate を作成します。GitHub の production 環境は main だけに許可し、次の Secrets を設定します。

- CLOUDFLARE_ACCOUNT_ID と CLOUDFLARE_API_TOKEN で Workers、D1、Access のアプリとポリシー、サービス用トークン、対象ゾーンのルートを管理します。
- R2_KEY_ID と R2_SECRET は状態ファイルとロックの読み書きに使います。
- HOSTNAME_CONSOLE はホスト名、ACCESS_TEAM は Access のチームドメイン、OWNER_EMAIL は本人だけに許可するメールアドレスです。

main の検査後に Terraform を適用し、D1 のマイグレーション、Web と API の配信、未認証時の転送と稼働中のリビジョンの確認を順に行います。削除を含むプランは適用しません。デプロイ後は本人としてログインし、全体と取り込み画面を確認します。

## エージェント

ローカルの MCP クライアントから node apps/agent/index.ts を標準入出力で起動します。CONSOLE_HOST にホスト名、CONSOLE_CLIENT_ID と CONSOLE_CLIENT_SECRET に専用のサービス資格を設定します。Terraform の client_id と client_secret は秘密情報として扱い、ログやリポジトリに残しません。list_targets、get_metrics、get_sync_status だけを提供します。get_metrics は指定した媒体と対象について観測日時が新しい順に 100 件を返します。
