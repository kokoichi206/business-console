# Business Console の作業方針

このリポジトリは公開しています。ダッシュボードを使うのは運営者本人です。サンプルやスクリーンショットには架空のデータを使い、実績や別名義の対応関係をコード、PR、CI ログに残さないでください。

## 変更に応じて読むもの

| 作業 | スキル |
| --- | --- |
| 名義やサイトの追加と公開範囲の確認 | [account-privacy](.agents/skills/account-privacy/SKILL.md) |
| 集計指標の追加や数値の食い違いの調査 | [metric-comparison](.agents/skills/metric-comparison/SKILL.md) |
| 画面の変更とブラウザでの確認 | [dashboard-ui](.agents/skills/dashboard-ui/SKILL.md) |
| D1 のスキーマ変更と旧データの移行 | [d1-migration](.agents/skills/d1-migration/SKILL.md) |
| 本人用 API とエージェントの権限変更 | [access-boundaries](.agents/skills/access-boundaries/SKILL.md) |
| Terraform や GitHub Actions の変更と配信の調査 | [deployment-review](.agents/skills/deployment-review/SKILL.md) |
| README と手順書の編集やコードコメントの整理 | [docs-and-comments](.agents/skills/docs-and-comments/SKILL.md) |

## 実装と確認

- [構成と検査コマンド](docs/development.md)を起点に、変更した経路を入力から画面までたどります。値の取得は画面側で行い、表示部品には値と操作を渡します。
- 本人用の画面と `/api/`、サービス認証用の `/agent/` を分けます。[テスト用の認証](tests/local.ts)は Playwright のローカルサーバーに限ります。
- 変更した振る舞いを再現するテストを選びます。外部 API の応答を差し替えたテストと実サービスでの確認は結果を分けて報告します。
- [main へのマージで配信が始まります](.github/workflows/deploy.yml)。PR は独立して検証・差し戻しできる単位に分けます。マージを依頼された場合は必須チェック `verify` と配信結果を確認します。
