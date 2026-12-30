---
name: access-boundaries
description: Cloudflare Access、Worker の認可、本人用 API、読み取り専用 MCP の経路や公開項目を変えるときに使う。
---

# 誰が何を読めるかを検査する

変更する経路ごとに、呼び出し元、HTTP メソッド、許可する項目を特定する。サービス用の経路を増やす場合は、既存の本人用 API の応答に認証情報や明細が含まれていないかを確認する。

1. [Access のアプリとポリシー](../../../infra/terraform/main.tf)でホスト全体と `/agent/*` の割り当てを確認する。[Worker の JWT 検証](../../../apps/api/index.ts)で issuer と audience、サービス用の `common_name` がどの設定を参照するかを追う。
2. [ルート](../../../apps/api/app.ts)では本人用とサービス用の両方を試す。許可した取得が成功し、別の役割での取得が 403、正しいサービス資格での書き込みが 405 になることを確認する。本人の更新操作なら異なる Origin での拒否も確認する。
3. MCP を変更した場合は[公開ツールの一覧](../../../tests/agent.test.ts)と[実際の応答](../../../apps/agent/index.ts)の両方を見る。ツール一覧だけでは応答に含まれる項目を検証できない。

`bash infra/terraform/check.sh` は模擬プロバイダーでポリシーを検査する。`npm run build && npm run e2e -- tests/console.spec.ts` はテスト用の認証でルートを検査する。どちらも実際の Access のログインや JWT 署名の検証を通らない。実環境の確認を行った場合は別に報告する。
