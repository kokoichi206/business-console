---
name: deployment-review
description: GitHub Actions や Terraform の変更で配信範囲を検査するときと、本番配信の失敗箇所や稼働中の版を調査するときに使う。
---

# 本番配信の範囲と停止位置を調べる

## どの工程が動くか

[配信ワークフロー](../../../.github/workflows/deploy.yml)でイベントと対象の SHA を確認する。push の比較元は同じワークフローの main での前回成功時点。途中で失敗した場合は直前のコミットより前にさかのぼる。

対象のコミットをチェックアウトし、前回成功した SHA を `BASE_SHA` に入れて `bash scripts/deploy-changes.sh "$BASE_SHA"` を実行する。初回と手動配信は `bash scripts/deploy-changes.sh full` で確認する。いずれも配信自体は行わない。

- 配信対象のパスを変えたら [差分のテスト](../../../scripts/test-deploy-changes.sh)で、変更した場合と変更しなかった場合のフラグを確認する。ファイルの移動は旧パスの削除と新パスの追加として扱う。
- 配信の順番を変えたら `bash scripts/test-deploy.sh` で、置き換えを含む計画と D1 適用失敗の停止位置、トラフィックの切り替え先を確認する。
- Terraform の変更では `bash infra/terraform/check.sh` を実行する。Action やプロバイダーの更新時は[依存関係の更新手順](../../../docs/development.md)を参照する。

## どこまで反映されたか

[配信スクリプト](../../../scripts/deploy.sh)と実行ログの最後の工程を照合する。Worker のアップロードとトラフィックの切り替えは別の工程。切り替え前でも SQL が適用済みの場合があり、切り替え後でもルートと Cron の反映やリビジョン確認が失敗する場合がある。

実行 URL、対象 SHA、確認できた最後の成功工程、稼働中の版を分けて報告する。実行ログに出ていない値を推測しない。調査だけの依頼で本番ジョブを再実行しない。
