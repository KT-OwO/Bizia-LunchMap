# Bizia LunchMap

福岡市博多区周辺の架空ランチ候補を検索し、一覧・地図代替表示・詳細モーダルで比較できる React + Vite アプリです。公開先は Cloudflare Workers です。現在の画面は `PLAN.md` の Phase 1〜2 に相当するモックデータを表示します。

Node.js 22.12 以上を使用し、以下のコマンドはリポジトリのルートで実行してください。

```bash
npm ci
npm run dev
```

品質確認は `npm run lint`、`npm test`、`npm run build` で行います。ビルドには型チェックが含まれます。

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
