# ステップ 4（仕上げ）：3 パターン比較ランチャー整備＆`k1-log.com` 公開仕上げ

## このステップの目的
B（通常版）・A（品質プロンプト追加版）・C（ブラッシュアップ版）の **3 パターンを遊び比べられる比較ランチャー（`index.html`）** をブログ公開水準に磨き上げ、favicon / OGP / `k1-log.com` 戻りリンク / サブパス配信確認を整えて公開準備を完了させます。
あわせて、独立審査で見つかった C の軽微な初見ストレス（かまくら 2 か所の反応距離）を 1 点だけ仕上げます。

---

## 最重要ルール：B・A の凍結保存（絶対厳守）
- **`src/baseline/`・`baseline.html`・`tests/baseline/`（B）および `src/enhanced/`・`enhanced.html`・`tests/enhanced/`（A）は比較の証拠として一切変更しないこと。**

---

## 実装要件

### 1. 3 パターン比較ランチャー（`index.html` / `src/launcher/`）の本仕上げ
- **左上の戻りリンク**：`3rd-game` と同じ `k1-log.com` 連携として、控えめな **「← K1 LOG」** リンク（固定パス `/play/`、タップ領域 44px 以上）を配置する。
- **3 枚カード（B / A / C）の比較 UI**：
  - それぞれの代表スクリーンショットから軽量なサムネイル（例：`public/thumbs/baseline.jpg`・`enhanced.jpg`・`polished.jpg`、幅 640px 程度・各 50〜80KB 目安）を生成し、相対パス（`./thumbs/...`）でカード上部に表示する。
  - 各カードに **タグ・タイトル・制作条件（所要時間／特徴）・2〜3 行の見どころ・押しやすい起動ボタン（高さ 48px 以上）** をすっきり配置する：
    1. **Before（通常版）**：`./baseline.html` — 約 10 分・要望のみ。碁盤目の雪の町と結晶 12 個集め。道路と雪上の挙動差あり。
    2. **After（品質プロンプト追加版）**：`./enhanced.html` — 約 1 時間・AI 自律のみ。現実の温泉街・合掌集落を参考に、独立審査を経て見た目と音が劇的に進化。
    3. **Brushed-up（ブラッシュアップ版・おすすめ表示）**：`./polished.html` — A をもとに実機レビュー反映＆再審査。アクセル・ブレーキ・ハンドルの 3 操作ドリフト、3 種の路面差（圧雪／新雪／アイスバーン）、自由に走れる雪原 3 か所、起動高速化。
  - **レスポンシブ**：PC（1280×720）では 3 枚横並びでファーストビューに気持ちよく収まり、スマホ縦（360×640）・スマホ横（740×360）でも崩れ・はみ出しがないこと。
  - **トンマナ**：夜の雪山の温かな灯り（深い夜紺 × 温かな灯火ゴールド）に合わせ、文字コントラストを十分確保する。`prefers-reduced-motion` にも配慮する。
- **フッター補足**：
  - 最短記録や音量設定はこのブラウザの中にのみ保存される旨を、控えめな枠で小さく明記する。

### 2. 公開用アセット（favicon / OGP / メタタグ）
- **`public/favicon.svg`**：夜の雪山の町ドライブをイメージした軽量 SVG アイコンを作成し、`index.html` と `polished.html` に設定する。
- **`public/ogp.jpg`（1200×630・200KB 目安以下）**：Before（通常版）と Brushed-up（ブラッシュアップ版）の画面比較がひと目で伝わる OGP 画像を作成する。
- **`index.html` のメタタグ**：`description`、`og:title`、`og:description`、`og:type`、`og:image`（`./ogp.jpg`）、`twitter:card`（`summary_large_image`）を設定する。

### 3. C（`src/polished/`）の小さな仕上げ 1 件（かまくら反応距離）
- 独立審査レポート（`docs/proposals/polished-review.md`）で指摘された「道の端を走ると反応距離 9.5m にわずかに届かず灯せないかまくら 2 か所」を解消するため、`src/polished/core/quest.ts` の `LIGHT_RADIUS` を `11.0` 程度へ微調整する（かまくら配置自体は A と揃えるため変更しない）。
- `tests/polished/` に、全 12 かまくらについて道の左端・右端どちらを走っても反応距離内に収まることを確認する単体テストを追加する。

### 4. サブパス配信確認＆最終ドキュメント整理
- `npm run build` 後の `dist/` を、実際の公開先を模したサブパス（例：`/games/snow-drive-trial/`）に置いて以下を確認する：
  - ランチャーのサムネイル画像 3 枚・favicon・OGP 画像が 404 にならないこと
  - B / A / C の 3 ページすべてが起動し、「比較ページへ戻る」でランチャーへ戻れること
  - 「← K1 LOG」のリンク先が `/play/` になっていること
- `docs/SPEC.md`・`docs/UI_DESIGN.md`・`README.md` を最終状態へ更新する（`README.md` に `dist/` を `k1-log.com` のサブパスへ置く公開手順メモを記載）。
- `docs/proposals/release-check.md`（＋ `docs/proposals/release/` にランチャー PC／スマホ縦／スマホ横および OGP の確認画像）を作成し、確認結果とバンドルサイズ概要を記録する。

---

## 着手〜完了の進行ルール（`CLAUDE.md` 準拠）

1. **着手前（必須）**：作業ブランチを作成し、`docs/tasks/README.md` と `docs/ROADMAP.md` のステップ 4 を `- [-]` に更新して push、Draft PR（`[WIP] ステップ4：3パターン比較ランチャー＆ブログ公開仕上げ`）を作成する。
2. B・A のファイルを一切変更していないことを `git diff --name-only main` で確認する。
3. 完了時：`docs/proposals/release-check.md` を作成し、`docs/tasks/README.md` と `docs/ROADMAP.md` を `- [x]` に更新、`npm run typecheck` / `npm run test` / `npm run build` すべて成功を確認して PR を Ready → マージ → GitHub Actions（`ci.yml`）の成功を確認してオーナーへ日本語で報告する。
