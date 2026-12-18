# Bizia LunchMap

北九州市小倉北区のランチ店を一覧・地図・詳細パネルで探せる React + Vite アプリです。運営側が D1 に店舗情報を登録し、利用者はログインなしで口コミや食事写真を投稿できます。写真ファイルは非公開の Cloudflare R2 に保存し、運営側が公開した口コミと写真を店舗詳細に表示します。地図は OpenStreetMap を元にした Protomaps Light です。

Node.js 22.12 以上が必要です。Windows では、リポジトリ直下の `起動.bat` をダブルクリックすると、初回のパッケージインストールとローカル D1 の準備が済んだ後、ブラウザーでアプリが開きます。起動のたびに未適用のローカルマイグレーションが自動で適用されます。終了するときは、起動したウィンドウで Ctrl+C を押してください。

コマンドで起動する場合は、リポジトリのルートで以下を実行してください。

```bash
npm ci
npm run db:init:local
npm run dev
```

品質確認は `npm run lint`、`npm test`、`npm run build` で行います。ビルドには型チェックが含まれます。

### ローカルの管理画面

`.dev.vars.example` を参考に、ルートの `.dev.vars` に `ADMIN_DEV_TOKEN` を設定します。24文字以上の十分にランダムな値を使い、設定後に開発サーバーを再起動します。ローカルの `/admin/login` でその値を入力すると、店舗一覧・登録・投稿管理を利用できます。

D1 の初期化で小倉北区のエリアとカテゴリが作成されます。公開店舗は管理画面で入力します。公開画面に表示されるのは掲載状態が「公開」の店舗です。テスト用の架空店舗は投入しません。

## 地図データ

- `public/maps/kokurakita.pmtiles` は、[Protomaps の2026年11月28日ビルド](https://build.protomaps.com/20261128.pmtiles) からアプリの表示範囲に重なるタイル（ズーム10〜15）を抽出したものです。地図データの出典は [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) です。地図ラベル用のフォントとアイコンは Protomaps の公式配信先から読み込みます。
- 行政界には [『歴史的行政区域データセットβ版』（CODH作成） doi:10.20676/00000447](https://geoshape.ex.nii.ac.jp/city/resource/40106A1974.html) の2023年1月1日時点の GeoJSON（元データは国土交通省の[国土数値情報「行政区域データ」](https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-N03-2023.html)）を使用しています。

## Cloudflare Workers で公開

公開用のビルドをローカルで確認できます。

```bash
npm run build
npm run preview
```

Cloudflare にログインし、公開するアカウントで次を実行します。公開先の URL は Wrangler が表示します。

`wrangler.jsonc` の D1 と R2 バケットが公開環境に存在することを確認します。R2 バケット `bizia-lunchmap-food-photos` は非公開にします。D1 には最初に基本定義を適用し、続けてマイグレーションを実行します。

```bash
npx wrangler login
npx wrangler d1 execute my_app_db --remote --file=./schema.sql
npx wrangler d1 migrations apply my_app_db --remote
npm run deploy
```

管理者向けには同じ Cloudflare Access アプリで `/admin`、`/admin/*`、`/api/admin/*` を保護し、Worker に `ACCESS_TEAM_DOMAIN`（`https://<team>.cloudflareaccess.com`）と `ACCESS_AUDIENCE`（そのアプリの AUD）を設定します。許可する管理者は D1 の `admin_users` に `provider = 'cloudflare-access'`、`provider_user_id = 検証済みのAccessトークンのsub`、`enabled = 1` で登録します。 [Cloudflare Access のトークン検証](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/)

ローカル用の `ADMIN_DEV_TOKEN` は公開環境の設定に含めません。検索エンジン向けの `noindex` はHTMLとWorkerのレスポンスに設定済みです。

既存の公開環境を更新する場合も、デプロイ前に `npx wrangler d1 migrations apply my_app_db --remote` で未適用のマイグレーションを反映します。

Cloudflare Workers Builds を利用する場合はリポジトリのルートを指定し、ビルドコマンドを `npm run build`、デプロイコマンドを `npx wrangler deploy` に設定します。

### GitHub Actions から公開

GitHub リポジトリの **Settings → Secrets and variables → Actions** に `CLOUDFLARE_API_TOKEN` と `CLOUDFLARE_ACCOUNT_ID` を登録します。[Cloudflare の設定手順](https://developers.cloudflare.com/workers/ci-cd/external-cicd/github-actions/)

`main` 向けのプルリクエストでは品質チェックとビルドが走ります。`main` への push または `main` を対象とした手動実行では、チェックが通ると Workers へデプロイします。公開の自動化には GitHub Actions または Workers Builds のどちらかを設定してください。

## ローカル D1 の初期化

次を実行すると、`my_app_db` バインディングのローカル D1 に `schema.sql` と未適用のマイグレーションを適用します。ローカルD1とR2の開発データは `my-app/.wrangler/state` に保存されます。

```bash
npm run db:init:local
```

口コミは1,000文字まで、食事写真はJPEG・PNG・WebPの1枚5 MBまでです。どちらも運営の確認後に公開されます。

## 店舗詳細の事前取得

地図画面を開くと、検索条件にかかわらず全公開店舗の基本情報を取得します。その後、各店舗の写真URL・口コミの1ページ目とヘッダー写真を低優先度で取得します。ヘッダー写真は1枚ずつ読み込みます。その他の写真ファイルと投稿の2ページ目以降は店舗詳細で表示するときに取得します。

事前取得した店舗情報、写真URL、口コミはIndexedDBに保存し、同じブラウザでタブを閉じた後も取得から24時間再利用します。IndexedDBが使えない場合はメモリ上で保持します。公開写真はブラウザに24時間キャッシュされます。掲載内容の変更や公開取り下げの後も、取得済みの内容が最大24時間表示される場合があります。管理画面のプレビューはキャッシュしません。
