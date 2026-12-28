# 4th-game-trial

**「プロ水準の品質・実画面確認・作り直し・独立審査を促すプロンプトを 1 つ足すだけで、3D ブラウザゲームの仕上がりがどこまで変わるか」** を検証する実験プロジェクトです。

同じ要望（「小さな車に乗って、夜の雪山の町を走る 3D ドライビングゲーム」）を、同じリポジトリの中で 3 通りに作り、ブラウザ上で乗り比べます。

| 版 | ページ | 作り方 |
|---|---|---|
| Before（通常版） | `baseline.html` | 要望だけ。約 10 分 |
| After（品質プロンプト追加版） | `enhanced.html` | 品質の指示を足し、AI だけで制作。約 1 時間 |
| Brushed-up（ブラッシュアップ版） | `polished.html` | After に、遊んだ感想と独立審査を反映 |

入口は比較ページ `index.html` です。Before と After は比較の証拠として凍結しています。

---

## ドキュメント構成

- [CLAUDE.md](./CLAUDE.md) — Claude Code 向けの実装ガイドライン・検証の公正性ルール・サブエージェント運用
- [docs/SPEC.md](./docs/SPEC.md) — 検証仕様書（共通ベース要望・マルチページ独立構成）
- [docs/ROADMAP.md](./docs/ROADMAP.md) — Phase 1（Before）〜 Phase 4（比較ランチャー＆公開仕上げ）の計画
- [docs/UI_DESIGN.md](./docs/UI_DESIGN.md) — スマホ／PC 操作性・検品チェックリスト
- [docs/tasks/README.md](./docs/tasks/README.md) — Claude Code 向け実装タスク指示書一覧
- [docs/proposals/README.md](./docs/proposals/README.md) — 検証ログ・スクリーンショット・改善提案の置き場

---

## 開発・検証体制

- **企画・検証設計**：オーナー ＋ Antigravity（企画ディレクター役）
- **実装・テスト・PR マージ**：Claude Code チーム（ルールは [CLAUDE.md](./CLAUDE.md)）

### 公開・CI について
- 公開は `k1-log.com` 側で行う想定のため、GitHub Actions（[`.github/workflows/ci.yml`](./.github/workflows/ci.yml)）は確認のみです（型チェック・テスト・ビルド）。GitHub Pages へは公開しません。
- ビルドしてできる `dist/` は相対パス（`base: './'`）のマルチページ構成とし、どのサブパスに置いても動作する設計とします。

### `k1-log.com` への公開手順メモ
1. `npm ci` と `npm run build` を実行する。
2. できた `dist/` の**中身すべて**を、公開先のフォルダ（例：`/games/snow-drive-trial/`）へ置く。`thumbs/`・`assets/`・`favicon.svg`・`ogp.jpg` も忘れずに置く。
3. 公開先の URL を、**末尾の `/` を付けて**開く。`/` がないと画像やゲームが見つからないことがある。
4. SNS で共有したときの画像を確実に出すため、公開先が決まったら `index.html` の `og:image` を `https://` から始まる URL（例：`https://k1-log.com/games/snow-drive-trial/ogp.jpg`）に書き換えてからビルドする。相対パスのままでは、画像を読み取れないサービスがある。
5. 「← K1 LOG」は `https://k1-log.com/play/` へ戻る。

公開前の確認結果は [docs/proposals/release-check.md](./docs/proposals/release-check.md) にあります。
