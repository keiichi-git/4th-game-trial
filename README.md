# 4th-game-trial

ブラウザで動作する 4 作目のゲーム開発プロジェクト（企画・試作フェーズ）。
3 作目（`3rd-game`）で確立した企画ディレクター × Claude Code チームの開発体制・ドキュメント体系・確認のみ CI を引き継いで構築しています。

---

## ドキュメント構成

- [CLAUDE.md](./CLAUDE.md) — Claude Code 向けの実装ガイドライン・制約事項・サブエージェント運用
- [docs/SPEC.md](./docs/SPEC.md) — ゲーム仕様書（Single Source of Truth）
- [docs/ROADMAP.md](./docs/ROADMAP.md) — Phase 1〜3 の段階的開発ロードマップ
- [docs/UI_DESIGN.md](./docs/UI_DESIGN.md) — 画面構成・配色・スマホ／PC 操作性指針・検品チェックリスト
- [docs/tasks/README.md](./docs/tasks/README.md) — Claude Code 向け実装タスク指示書一覧
- [docs/proposals/README.md](./docs/proposals/README.md) — 次ステップに向けた提案書・土台メモ・実機確認項目の置き場

---

## 開発体制

- **企画・ディレクション**：オーナー ＋ Antigravity（企画ディレクター役）
- **実装・テスト・PR マージ**：Claude Code チーム（ルールは [CLAUDE.md](./CLAUDE.md)）

### 公開・CI について
- 公開は `k1-log.com` 側で行う想定のため、GitHub Actions（[`.github/workflows/ci.yml`](./.github/workflows/ci.yml)）は確認のみです（型チェック・テスト・ビルド）。GitHub Pages へは公開しません。
- ビルドしてできる `dist/` は相対パス（`base: './'`）とし、どのサブパスに置いても動作する設計とします。