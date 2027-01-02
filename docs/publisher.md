# X の予約と実績収集

「設定」の「連携」で Buffer の投稿先を登録すると、本人は「投稿管理」から予約できます。X の実績取得と投稿専用 MCP はアカウントごとに個別に有効化します。どちらも初期状態では停止しています。

過去の画面記録だけを比較するときは [手動観測の取り込み](social-history.md) を使います。X の従量課金や予約を伴いません。

## 初期設定

1. [配信](development.md)で D1 のテーブルと投稿専用の Access アプリを作成します。Worker Secret `SOCIAL_KEY` に暗号学的乱数 32 バイトの base64url 表現を設定します。設定済みの鍵を上書きすると保存済みの認証情報を復号できなくなります。
2. Buffer に X を接続し、[個人用 API キー](https://publish.buffer.com/settings/api)を発行します。[権限](https://developers.buffer.com/guides/authentication.html)は `account:read`、`posts:read`、`posts:write`、動画を使う場合は `assets:read` と `assets:write` を選びます。
3. 「連携」の「Buffer のキーを追加・更新」でキーを入力し「チャンネルを確認」を押します。X のアカウントとユーザー ID を確認し、共通名とキーの期限を入力して「連携を保存」を押します。共通名は英小文字で始まる 40 文字以内の英小文字・数字・ハイフン・アンダースコアです。
4. 別のアカウントにも同じ手順を繰り返します。キーは共通名ごとに保存します。同じキーを複数のチャンネルに登録した場合も更新は各共通名で行います。期限まで 30 日を切ると更新の案内を表示します。登録した期限日の UTC 0 時以降に公開する予約は受け付けません。

Buffer キーと X の認証情報は共通名とサービスを指定して暗号化し、D1 に保存します。投稿本文、リンク、任意のメタデータ、予約状態、実績の履歴は非公開の D1 に保存します。動画は Buffer に送り、D1 には保存しません。

## 投稿専用 MCP

本人が「連携」で「投稿用 MCP に閲覧と予約・取消を許可」を選び「権限を保存」を押します。投稿用のサービス資格は許可したすべての共通名を操作できます。許可を外しても既存の予約は公開されます。[読み取り専用の MCP](agent.md) からは予約も実績も参照できません。

クライアント側で `npm ci` の実行後、リポジトリのルートで `node apps/agent/publisher.ts` を標準入出力で起動します。非公開の実行環境から次の値を渡します。

| 環境変数 | 値 |
| --- | --- |
| `CONSOLE_HOST` | Console のホスト名 |
| `PUBLISHER_CLIENT_ID` | Terraform 出力の `publisher_client_id` |
| `PUBLISHER_CLIENT_SECRET` | Terraform 出力の `publisher_client_secret` |
| `PUBLICATION_VIDEO_DIR` | 投稿してよい MP4 だけを置くディレクトリ。動画を使う場合に設定 |

`list_publication_accounts` で共通名と表示名を確認します。次の例では `schedule_publication` の 1 回の呼び出しで、URL の生成、動画のアップロード、予約を行います。日時はタイムゾーン付きで 5 分以上先を指定します。動画を付けない場合は `video` を省略します。

```json
{
  "account": "sample",
  "external_key": "example-001",
  "scheduled_at": "2031-05-02T19:30:00+09:00",
  "text": "サンプルの紹介 {{link}}",
  "landing_url": "https://example.org/demo/?utm_campaign=example",
  "video": "demo.mp4",
  "metadata": { "tags": ["sample"], "video_duration_sec": 12 }
}
```

- 本文の `{{link}}` は 1 か所に指定します。リンクの `utm_source` は `x`、`utm_medium` は `social`、`utm_content` は投稿ごとの UUID に置き換えます。`utm_campaign` がなければ `publication` を設定します。各 URL は公開されるため、内部の管理キーや非公開の企画名を含めないでください。
- 動画は指定ディレクトリ内の相対パスで指定します。上限は 30 MiB です。
- 同じ共通名と管理キーの再送は同じ内容と動画で行います。異なる内容では HTTP 409 になります。`get_publication_metrics` に `account` と `external_key` を渡して状態を確認します。通信断で結果が確定しなかった場合は「要確認」です。再予約前に Buffer のキューを確認してください。
- 取消は公開まで 2 分以上ある予約に対して `cancel_publication` に同じ 2 項目を渡します。変更時は取消済みを確認し、新しい管理キーで予約します。公開済みの X 投稿を削除する機能はありません。
- `list_publications` に `account` と必要に応じて `offset` を渡すと、新しい順に最大 50 件を返します。`compare_publications` は同じ `account` の管理キー 2 〜 10 件を `keys` に指定し、`hours` に 1、3、6、12、24、48 のいずれかを指定します。履歴の時刻は Unix ミリ秒です。

## X の実績を取得する

1. [X Developer Console](https://console.x.com/) で投稿先本人が所有するアプリを用意します。[料金と上限](https://docs.x.com/x-api/getting-started/pricing)を確認し、支出上限を設定します。重複課金の除外は保証されません。Console の月間観測件数は UTC 月単位の成功・失敗の記録数です。請求額の上限は X 側で管理します。
2. X の Apps で対象アプリの User authentication settings を開き、Web app（Confidential client）を選びます。Callback URI に「連携」で表示する `https://<Console のホスト>/api/social/x/callback`、Website URL にアプリのサイトを登録します。「X の読み取り用認証を設定」に [OAuth 2.0](https://docs.x.com/fundamentals/authentication/oauth-2-0/authorization-code) の Client ID と Client Secret を入力して認証します。権限は `tweet.read`、`users.read`、`offline.access` です。本人確認のために `GET /2/users/me` を 1 回呼びます（従量課金）。Buffer の投稿先とユーザー ID が一致した場合だけ接続を保存し、定期取得を停止します。月間観測件数に本人確認は含みません。
3. 「投稿管理」の「公開済みの投稿を登録」に管理キーと X 投稿 ID を入力し「登録して取得（従量課金）」を押します。「要確認」または「公開未確認」の予約に公開済みの ID を紐付ける場合は同じ管理キーを使います。取得結果と X 側の利用明細を確認します。
4. 継続する場合は「連携」で「X の定期取得を有効にする（従量課金）」を選び「権限を保存」を押します。停止するときはチェックを外して保存します。

予約時刻以降に Buffer の公開状態を確認し、送信日時と公開リンクの投稿 ID を保存します。X の収集は[本人のタイムライン](https://docs.x.com/x-api/users/get-posts)を投稿 ID で絞り込み、投稿者と ID が一致した投稿の作成日時を起点にします。公開から 24 時間は 5 分、72 時間までは 30 分、7 日までは 3 時間ごとに取得します。以降は 14、29、30、90 日の各時点で取得します。[非公開指標](https://docs.x.com/x-api/fundamentals/metrics)は 30 日未満だけ要求します。

「実績の履歴」は定点以降の最初の実測値を表示します。許容幅は 24 時間の定点までが 5 分、48 時間の定点が 30 分です。欠測は補完しません。クリック率は投稿単位の URL クリック数を表示回数で割った値です。個別 URL ごとのクリック数や遷移先での継続率は X の集計からは判定できません。

X の HTTP 401、402、403 で対象アカウントの定期取得を停止します。認証と残高を確認し「X から 1 回取得（従量課金）」で結果を確認してから再開してください。その他の取得失敗では間隔を延ばし、連続 8 回でその投稿の自動確認を停止します。
