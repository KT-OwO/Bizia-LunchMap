# My Design System 取り込み記録

- 参照元: `KT-OwO/My-Design-System`
- 参照コミット: `d6d08ec08a684bedb4e15f52b9184e93837687b5`
- 取り込み日: 2026-11-29
- 対象: `styles.css`, `themes/noodle.css`, `NOTICE`, `LICENSE-APACHE`
- テーマ: `html[data-theme="noodle"]`

上流ファイルは `src/styles/vendor/mds/` に原形のまま置く。製品固有のレイアウトや部品拡張は `src/styles/app.css` に置き、上流ファイルを直接編集しない。

更新時は同じ4ファイルを明示的なコミットから再取得し、Button、TextInput、Select、Disclosure、DialogのDOM構造、キーボード操作、375px / 768px / 1280pxの表示と差分を確認する。実行時にGitHubから読み込まない。
