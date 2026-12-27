# 4th-game-trial

**「プロ水準の品質・実画面確認・作り直し・独立審査を促すプロンプトを 1 つ足すだけで、3D ブラウザゲームの仕上がりがどこまで変わるか」** を A/B 比較で検証する実験プロジェクトです。

同じ要望（「小さな車に乗って、夜の雪山の町を走る 3D ドライビングゲーム」）を、同一リポジトリ内に **Before（通常版）** と **After（品質プロンプト追加版）** の 2 つ独立して構築し、ブラウザ上で乗り比べて検証します。

---

## ドキュメント構成

- [CLAUDE.md](./CLAUDE.md) — Claude Code 向けの実装ガイドライン・検証の公正性ルール・サブエージェント運用
- [docs/SPEC.md](./docs/SPEC.md) — 検証仕様書（共通ベース要望・マルチページ独立構成）
- [docs/ROADMAP.md](./docs/ROADMAP.md) — Phase 1（Before）〜 Phase 3（比較ランチャー仕上げ）の計画
- [docs/UI_DESIGN.md](./docs/UI_DESIGN.md) — スマホ／PC 操作性・検品チェックリスト
- [docs/tasks/README.md](./docs/tasks/README.md) — Claude Code 向け実装タスク指示書一覧（Before / After それぞれの依頼方法）
- [docs/proposals/README.md](./docs/proposals/README.md) — 検証ログ・スクリーンショット・改善提案の置き場

---

## 開発・検証体制

- **企画・検証設計**：オーナー ＋ Antigravity（企画ディレクター役）
- **実装・テスト・PR マージ**：Claude Code チーム（ルールは [CLAUDE.md](./CLAUDE.md)）

### 公開・CI について
- 公開は `k1-log.com` 側で行う想定のため、GitHub Actions（[`.github/workflows/ci.yml`](./.github/workflows/ci.yml)）は確認のみです（型チェック・テスト・ビルド）。GitHub Pages へは公開しません。
- ビルドしてできる `dist/` は相対パス（`base: './'`）のマルチページ構成とし、どのサブパスに置いても動作する設計とします。