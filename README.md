# Business Console

Business Console は運営者本人が投稿やゲームの実績を比較するためのダッシュボードです。公開日が違う動画の再生回数を「公開翌日から 7 日間」で比べたり、ゲームの開始回数が直前の 30 分より増えたページを探したりできます。

| 画面 | 比較できるもの | データの取得元 |
| --- | --- | --- |
| SNS・記事 | 予約状況、公開後の定点実績、取り込み時の前回比 | Buffer、X API、CSV |
| 動画 | 公開後の再生回数、登録数、再生位置ごとの視聴維持率 | YouTube API、投稿記録の CSV |
| ゲーム | パス別の全イベントの比較（30 分・1 時間・日別・週間）、公開後の開始回数、流入経路 | GA4、ゲーム集計の CSV |
| サイト | ページごとのイベント回数と人数、商品ごとの表示と選択 | GA4 |
| 連携 | チャンネルの日別実績、サイト別の推定収益、投稿先の権限 | YouTube、AdSense、Buffer、X |

## サンプルで画面を試す

[指定の Node.js](.node-version) を使い、リポジトリのルートで起動します。Google や Cloudflare の認証情報は不要です。

```sh
npm ci
npm run storybook
```

[Storybook の週間比較表](http://127.0.0.1:6006/?path=/story/games-weeklygametable--invite)を開くと、列の並べ替えや行の固定を試せます。上部のメニューでライトとダークを切り替えられます。

別のターミナルで次のコマンドを実行すると、Chromium とローカルの D1 を使って[公開記録](docs/examples/posts.csv)と[実績](docs/examples/metrics.csv)を読み込みます。閲覧数が 120 回から 155 回に増えると、画面には「前回比 +35 回」と表示されます。

```sh
npx playwright install chromium
npm run build
npm run e2e -- --grep "サンプル CSV"
```

テスト用の認証は [Playwright が起動する Worker](playwright.config.ts) だけで使います。`npm run dev` は本番と同じ [Cloudflare Access の認証](apps/api/index.ts)を使うため、認証情報なしで開くと HTTP 403 が返ります。

## 目的別ガイド

- [CSV の取り込み](docs/import.md) で入力形式と保存先を確認する
- [実績の読み方](docs/metrics.md) で比較期間と未報告の扱いを確認する
- [Google 連携](docs/google.md) で取得先を設定する。保存と削除の範囲は[データの取り扱い](PRIVACY.md)を参照
- [X の予約と実績収集](docs/publisher.md) で投稿先と投稿専用 MCP を設定する
- [読み取り専用の MCP](docs/agent.md) で投稿の実績や監視結果を取得する
- [開発と配信](docs/development.md) で変更箇所とテストを選ぶ。テーブルの変更は [D1 の変更手順](packages/db/README.md)を参照
