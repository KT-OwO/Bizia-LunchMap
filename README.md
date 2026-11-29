# Bizia LunchMap

北九州市小倉北区の架空ランチ候補を検索し、一覧・地図・詳細モーダルで比較できる React + Vite アプリです。地図には OpenStreetMap を元にした Protomaps Light を使い、小倉北区と表示範囲内の海を描画します。公開先は Cloudflare Workers です。

Node.js 22.12 以上を使用し、以下のコマンドはリポジトリのルートで実行してください。

```bash
npm ci
npm run dev
```

品質確認は `npm run lint`、`npm test`、`npm run build` で行います。ビルドには型チェックが含まれます。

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

```bash
npx wrangler login
npm run deploy
```

Cloudflare Workers Builds を利用する場合はリポジトリのルートを指定し、ビルドコマンドを `npm run build`、デプロイコマンドを `npx wrangler deploy` に設定します。

### GitHub Actions から公開

GitHub リポジトリの **Settings → Secrets and variables → Actions** に `CLOUDFLARE_API_TOKEN` と `CLOUDFLARE_ACCOUNT_ID` を登録します。[Cloudflare の設定手順](https://developers.cloudflare.com/workers/ci-cd/external-cicd/github-actions/)

`main` 向けのプルリクエストでは品質チェックとビルドが走ります。`main` への push または `main` を対象とした手動実行では、チェックが通ると Workers へデプロイします。公開の自動化には GitHub Actions または Workers Builds のどちらかを設定してください。

## ローカル D1 の初期化

次を実行すると、`my_app_db` バインディングのローカル D1 に `schema.sql` を適用します。既存のローカルデータは引き続き `my-app/.wrangler/state` を使用します。

```bash
npm run db:init:local
```

表示される店舗・住所・電話番号・URLはすべてUI検証用の架空データで、実在の店舗情報として利用できません。
