# Google 連携とデータの取り扱い

Business Console は運営者本人がチャンネルとサイトの実績を確認するために使う個人用アプリです。YouTube API サービス、Google Analytics Data API、Google AdSense Management API を利用します。[Google のプライバシーポリシー](https://policies.google.com/privacy)と [YouTube の利用規約](https://www.youtube.com/t/terms)が適用されます。

## 何を取得するか

YouTube と AdSense では本人が Google で許可した範囲から接続候補を取得します。本人が選んだ接続先の ID、表示名、集計時間帯と実績を保存します。Google Analytics では専用サービスアカウントに閲覧を許可したプロパティを使います。

| 対象 | 取得する情報 |
| --- | --- |
| YouTube チャンネル | 再生回数、視聴時間、登録数と解除数 |
| YouTube の公開動画 | ID、タイトル、公開日時、長さ、形式、再生回数、エンゲージビュー、平均視聴時間と割合、視聴維持率、高評価、コメント数、共有数、登録数と解除数 |
| AdSense | ホスト名、ページビュー、クリック数、推定収益と通貨 |
| Google Analytics | ページのパスやタイトル、イベントの種類と回数、ユーザー数、流入経路、ゲームの回答分布、商品名や表示・選択回数などの集計 |

権限は読み取り専用です。投稿、広告設定の変更、支払い操作は行いません。取得したデータを販売、広告配信、他の利用者への提供には使いません。

## どこに保存するか

YouTube と AdSense の認可中は、有効期間 10 分の暗号化 Cookie を使ってリクエストを照合し、接続先を選びます。接続後は Cloudflare Workers から定期的に実績を取得するため、更新用トークンを暗号化して Cloudflare D1 に保存します。

- YouTube と AdSense の集計は取得に成功すると最新の 28 日分に置き換えます。公開動画の基本情報も更新します。定期更新に失敗すると、前回の取得日時と実績を表示します。
- 動画の公開翌日を起点にした比較と視聴維持率は画面を開いたときに取得し、DB には保存しません。
- Google Analytics のゲーム別の 30 分・1 時間・日別の比較は画面を開いたときや操作時に取得し、データベースには保存しません。週間比較は直近 2 週間の集計を保存します。本人用の[読み取り専用エージェント](docs/agent.md)にも、設定したゲームと商品の監視結果を返します。

## 接続を解除するには

「連携」で対象の「接続の管理」を開き、「接続を解除」を選びます。アプリからその接続先の認証情報と集計を削除します。Google 側の元データは残ります。

Google 側のアクセス許可は [Google アカウントの接続管理](https://myaccount.google.com/connections)で取り消せます。お問い合わせ先は Google の同意画面に表示されるサポートメールです。

Google API から取得した情報の使用と転送は、用途制限を含む [Google API サービスのユーザーデータに関するポリシー](https://developers.google.com/terms/api-services-user-data-policy)に従います。
