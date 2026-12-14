# 検証環境のセットアップ

1アカウント用のサンプルです。専用のテスト用LINEアカウントと架空の記録を使ってください。公開リポジトリのファイルはそのままでは実データに接続しません。

## 1. LINEとシートを用意する

1. LINE Developersで同一プロバイダーにLINEログインとMessaging APIのチャネルを用意します。LINE公式アカウントをテスト利用者の友だちに追加します。
2. LINEログインのLIFFアプリにHTTPSの画面URLを指定し、Scopeに `profile` と `openid` を設定します。開発中は利用者のロールを確認してください。LIFF IDのハイフン前の数字をチャネルIDとして扱います。
3. 利用者のLINEユーザーIDを確認します。開発者自身の検証ならチャネル基本設定の「あなたのユーザーID」を使えます。他人のIDや表示名を代用しないでください。プロバイダーが異なるとユーザーIDは一致しません。
4. 非公開のGoogleスプレッドシートを作り、東京のタイムゾーンを選択。タブ名は `db`、1行目はA列から `date`、`status`、`updatedAt` の順。A列は書式なしテキストにし、日付は YYYY-MM-DD で入力します。

## 2. GASを準備する

スプレッドシートの「拡張機能」からApps Scriptを開き、[Code.gs](Code.gs) を貼り付けます。プロジェクトのタイムゾーンを東京にし、プロジェクトの設定から以下のスクリプトプロパティを登録します。

| 名前 | 設定値 |
| --- | --- |
| SHEET_ID | シートURLの /d/ と /edit の間にあるID |
| LIFF_ID | LINEログインチャネルで発行したLIFF ID |
| LINE_USER_ID | テスト利用者のUから始まるユーザーID |
| LINE_ACCESS_TOKEN | Messaging APIチャネルの有効なチャネルアクセストークン |
| RELAY_SECRET | Webhook中継専用のランダムな共有鍵。暗号学的に安全な乱数32バイト以上を16進表記などで登録 |

編集権限のある人は設定値にアクセスできるため、プロジェクトの共有を制限します。シークレットはソース、スクリーンショット、ログ、Issueに載せません。

1. エディタから verifyAccess、verifyClock、verifyReminderLogic を順番に実行します。必要なGoogle権限を確認し、実行ログのPASSを確認します。これらは通知を送信しません。
2. 「デプロイ」→「新しいデプロイ」→「ウェブアプリ」。実行者は自分、呼び出し元は匿名のHTTPリクエストを受けられる設定にします。シート自体の共有は不要です。GAS側の認証・認可を残してください。
3. 発行された /exec のURLを控えます。ブラウザから直接開いても error が login となり、records が返らないことを確認します。コードを更新したときは既存のデプロイを新バージョンに更新します。

## 3. 画面を配置して本人確認する

1. 自分の環境の [index.html](index.html) で、定数 GAS_API_URL の値を /exec URL、定数 LIFF_ID の値をLIFF IDに変更します。ファイル内の設定漏れチェックは残してください。この2つは公開されます。送信用トークンやユーザーIDは書きません。
2. HTTPSの静的ホスティングにHTMLを配置し、LIFFのエンドポイントURLと一致させます。GitHub Pagesを使う場合、GASや設定ファイルを含めず、公開してよい画面だけを配置します。
3. 許可対象のLINEアカウントでLIFFを開き、表示された16文字の照合番号を管理者が本人から直接確認します。GASのスクリプトプロパティ APPROVAL_CODE に番号をセットし、エディタで approveOwner を実行します。承認後はこのプロパティが消え、OWNER_HASH が保存されます。照合情報は一時キャッシュのため期限切れなら開き直します。
4. LIFFを再読み込みしてカレンダーを確認します。別アカウントからの参照・更新が拒否されることも検証してください。アカウントの変更時は旧データを引き継ぐ権限を確認し、テストごとに新規のシートとプロジェクトを使います。

## 4. LINEボタンを有効にする

[worker.js](worker.js) はCloudflare Workers用の中継サンプルです。Workerのシークレットに以下を設定します。

- LINE_CHANNEL_SECRET はMessaging APIチャネルのチャネルシークレット。アクセストークンとは別の値です。
- RELAY_SECRET はGASと同じ共有鍵です。
- GAS_URL はウェブアプリの /exec URLです。

Workerをデプロイし、Messaging APIのWebhook URLにWorkerのHTTPS URLを登録します。検証を実行しWebhookを有効にします。GASへ直接送ると中継認証で拒否されます。中継時にはLINEの署名をリクエスト本文の元のバイト列で検証します。ログにリクエスト本文や認証情報を残さないでください。再送のタイミングや外部サービスの応答遅延も検証してください。

## 5. 最後に定時処理を有効にする

Apps Scriptのトリガー画面で reminderTick を1件だけ登録します。デプロイはHead、イベントのソースは時間主導型、分ベースのタイマー、1分おきを選択します。時刻判定は日本時間です。通知対象となる架空の記録を使い、配信先、ボタン応答、シートの更新、二重押し時の挙動を確認します。停止するときはトリガーを削除し、ウェブアプリとWorkerの公開、LINEのWebhookを停止します。

## 参考

- [LIFFのユーザー情報をサーバーで扱う](https://developers.line.biz/ja/docs/liff/using-user-profile/)
- [Webhookの署名を検証する](https://developers.line.biz/ja/docs/messaging-api/verify-webhook-signature/)
- [LINEのリクエスト再試行](https://developers.line.biz/ja/docs/messaging-api/retrying-api-request/)
- [Apps Scriptの制限](https://developers.google.com/apps-script/guides/services/quotas)
- [WorkersのWeb Crypto](https://developers.cloudflare.com/workers/runtime-apis/web-crypto/)
