# Business Console の Google 連携とデータの取り扱い

Business Console は運営者本人が管理するチャンネルとサイトの実績を確認するための個人用アプリです。連携機能では YouTube API サービスと Google AdSense Management API を利用します。[Google のプライバシーポリシー](https://policies.google.com/privacy)と [YouTube の利用規約](https://www.youtube.com/t/terms)が適用されます。

## 取得する情報と目的

Google の認可画面で許可された範囲で接続候補を照会します。選択した接続先について、識別子、表示名、集計時間帯と次の実績を取得し、本人用の画面に表示します。

- YouTube はチャンネルごとの再生回数、視聴時間、チャンネル登録数と解除数。
- AdSense はアカウントごとのホスト名、ページビュー、クリック数、推定収益と通貨。

権限は読み取り専用です。投稿、広告設定の変更、支払い操作には使用しません。

## 保存と削除

認可中はリクエストの照合と接続先の選択のために有効期間 10 分の暗号化 Cookie を使います。接続後は Cloudflare Workers から Google に定期照会するために暗号化した更新用トークンを Cloudflare D1 に保存し、最新の 28 日分の集計で前回分を置き換えます。更新失敗時は前回取得日時とともに直近の成功分を表示します。これらのデータは外部への販売、広告配信、他の利用者への提供には使いません。

「連携」で対象の「接続の管理」から「接続を解除」を選ぶと、アプリ内の該当する接続情報と集計を削除します。Google 側の元のデータには影響しません。Google 側のアクセス許可は [Google アカウントの接続管理](https://myaccount.google.com/connections)から取り消せます。お問い合わせ先は Google の同意画面に表示されるサポートメールです。

Google API から取得した情報の使用と転送は、用途制限を含む [Google API サービスのユーザーデータに関するポリシー](https://developers.google.com/terms/api-services-user-data-policy)に従います。
