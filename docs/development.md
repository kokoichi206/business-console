# 開発と配信

## 変更箇所を探す

[Node.js](../.node-version) と [Terraform](../.tool-versions) のバージョンを合わせ、リポジトリのルートで `npm ci` を実行します。Web と API は同じ Cloudflare Worker から配信します。

| 変更内容 | 実装 |
| --- | --- |
| 画面と表示用の集計 | [React の画面](../apps/web/features)と[共通部品](../apps/web/components) |
| HTTP と定期取得 | [Hono のルート](../apps/api/app.ts)と [Worker の認証・スケジュール](../apps/api/index.ts) |
| Web と API が共有する入力・応答の型 | [Zod スキーマ](../packages/contracts/src) |
| D1 の保存と取得 | [クエリ](../packages/db/src)と[マイグレーション手順](../packages/db/README.md) |
| 投稿予約と実績収集 | [投稿専用 MCP](publisher.md) と [Worker](../apps/api/social.ts) |
| エージェントの読み取り権限 | [MCP ツール](../apps/agent/index.ts)と [Access ポリシー](../infra/terraform/main.tf) |

## 日付と時刻の境界

[日時の型と変換](../packages/contracts/src/time.ts)を Web と API で共有します。時刻を含む API 入力には `Z` またはオフセットが必要です。出力は UTC の ISO 8601 形式でミリ秒まで含めます。期間の始点・終点と取得時刻はアプリ内では `Date` です。

- 日付だけの値には `CalendarDay` を使い、日本時間の集計日には `JstDay` を使います。YouTube と AdSense の日付は[各サービスの集計時間帯](metrics.md)で決めます。
- [D1 の日時列](../packages/db/src/schema.ts)のうち、投稿の日時は UTC の文字列、ゲームの公開日時や同期時刻は Drizzle の `timestamp_ms` で読み書きする整数です。GA4 の日別 JSON は既存の配列形式を保ち、API 応答を組み立てるときに先頭のミリ秒を `Date` に変換します。
- ゲーム側が読む [R2 の人気集計](../apps/api/popularity.ts)のバージョン 1 では、`observed` と `weeklyFetched` は Unix エポックからのミリ秒です。

## ローカルで検査する

[CI](../.github/workflows/ci.yml) は main 宛ての PR と配信前に以下の検査を並列で実行します。すべて成功すると必須チェック `verify` が通ります。検査だけを再実行するときは `ci` を選びます。

| 検査対象 | コマンド |
| --- | --- |
| マイグレーション、型、lint、単体テスト、D1 | `npm run check` |
| Web と Worker のビルド | `npm run build && npm run worker:check` |
| Storybook のビルド、操作、アクセシビリティ | `npm run storybook:build && npm run storybook:test` |
| ローカル D1 での画面操作と権限 | `npm run build && npm run e2e` |
| Terraform の整形、構文、Access の権限 | `bash infra/terraform/check.sh` |
| 配信する工程と失敗時の停止位置 | `bash scripts/test-deploy-changes.sh && bash scripts/test-deploy.sh` |

ブラウザの検査には `npx playwright install chromium` が必要です。E2E はポート 8791 でテスト用 Worker を起動します。先に `npm run dev` を止めてください。Storybook は `apps/web/storybook-static` に出力し、本番で配信する `apps/web/dist` には含めません。

## 依存関係を更新する

- npm は [package-lock.json](../package-lock.json) を使います。依存を変えたら対応する `package.json` と一緒に差分を確認します。
- [Terraform CI](../.github/workflows/ci-terraform.yml) は設定とテストを一時ディレクトリにコピーし、プロバイダーのロックファイルを読み取り専用で使います。テストは Cloudflare を模擬し、本番の state や認証情報を使いません。プロバイダーを更新したら `terraform -chdir=infra/terraform providers lock -platform=darwin_arm64 -platform=linux_amd64` で[ロックファイル](../infra/terraform/.terraform.lock.hcl)を更新します。
- [ワークフロー CI](../.github/workflows/ci-github-workflows.yml) は Actions の依存関係、記述規約、zizmor、ShellCheck、配信スクリプトを検査します。Action の `uses` を変更したら [gh-actions-lock](https://github.com/github/gh-actions-lock) で次を実行します。

```sh
gh extension install github/gh-actions-lock --pin v0.4.1
gh actions-lock
gh actions-lock --verify-local
gh actions-lock --verify
```

拡張機能のインストールは初回だけです。[actions.lock](../.github/workflows/actions.lock) のコミット、所有者 ID、リポジトリ ID を `uses` と照合します。共通の lint Action も実行するコミットをここで固定します。

## 本番配信の対象を確認する

[deploy.yml](../.github/workflows/deploy.yml) は main への push で起動します。前回成功した実行のコミットと今回のコミットを[比較](../scripts/deploy-changes.sh)するため、前回失敗した変更も次の配信に含まれます。

| 変更例 | 本番で実行する処理 |
| --- | --- |
| Markdown、`tests/`、Terraform のテストのみ | なし |
| Web または API のみ | Terraform の出力を読み、Worker を更新 |
| マイグレーションまたはルートの npm 依存関係 | D1 に未適用の SQL を適用し、Worker を更新 |
| Terraform の構成、配信スクリプト、`actions.lock` | Terraform、D1、Worker をすべて更新 |

初回と main の手動実行では全工程を選びます。実行中の配信は取り消しません。本番ジョブの開始時に main の先頭と一致しないコミットは拒否します。

[配信スクリプト](../scripts/deploy.sh)は Terraform の削除や置き換えを含む計画を拒否します。実行サマリーには操作別件数だけを記録します。新しい Worker をアップロードし、必要な D1 更新が成功したらその版に切り替えます。続いてルートと Cron を反映し、未認証時の転送と稼働中のリビジョンを検査します。

配信後は本人用の「BI」と「設定」の「CSV 取り込み」を確認します。D1 の更新後に配信が失敗した場合、適用済みの SQL は残ります。[旧 Worker との互換性](../packages/db/README.md)を確認してください。

## 本番環境の設定

既存の Worker が配信先です。Terraform の [backend](../infra/terraform/backend.tf) には非公開の R2 バケット `business-console-tfstate` を使います。GitHub の `production` 環境を main に限定し、次の Secrets を設定します。

| GitHub Secrets | 用途 |
| --- | --- |
| `CLOUDFLARE_ACCOUNT_ID`、`CLOUDFLARE_API_TOKEN` | Workers、D1、R2 バケット、Access、サービストークン、対象ゾーンのルートの管理 |
| `R2_KEY_ID`、`R2_SECRET` | state とロックの読み書き |
| `HOSTNAME_CONSOLE`、`ACCESS_TEAM`、`OWNER_EMAIL` | 管理画面のホスト名、Access のチームドメイン、本人のメールアドレス |

GitHub Secrets の変更や実環境のずれを反映するには main の `deploy` を手動実行します。[Google 連携](google.md)の認証情報は Worker の Secrets に設定します。
