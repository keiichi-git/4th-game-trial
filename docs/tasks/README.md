# 実装タスク指示書一覧（Claude Code 向け）

このフォルダには、オーナーと Antigravity（企画ディレクター役）で決定した検証・実装タスク指示書を順番に置いてあります。

## 使い方（オーナー向け）

Claude Code に次のように伝えるだけで、順番に実装を進められます：

> `docs/tasks/step04-launcher-and-release-polish.md` を読んで実装してください。

## タスク一覧（`[ ]` 未着手 ／ `[-]` 🚧 実装中 ／ `[x]` 完了）

- [x] **ステップ 1（B：Before）**：[基盤構築＆通常版「夜の雪山の町 3D ドライブ」](./step01-baseline-snowy-drive.md)（凍結保存）
- [x] **ステップ 2（A：After）**：[品質プロンプト追加版「雪灯りドライブ」（ゼロから独立構築）](./step02-enhanced-snowy-drive.md)（凍結保存）
- [x] **ステップ 3（C：Brushed-up）**：[ブラッシュアップ版（セガラリー風 3 操作雪道ドリフト・路面差＆雪原開放・人削除・起動高速化）](./step03-polished-snow-drift.md)
- [x] **ステップ 3.5（C の修正）**：[独立審査の「先に直したい」5 件](../proposals/polished-review.md)（ドリフトの角度・壁走り・黒い崖・ペダルの滑らせ操作・延びるタイヤ痕）
- [-] **ステップ 4（仕上げ）**：[3 パターン比較ランチャー（`index.html`）整備＆`k1-log.com` 公開仕上げ](./step04-launcher-and-release-polish.md)

---

## Claude Code 向け共通ルール
- **着手時のステータス共有（必須）**：実装を始める前に、まず作業ブランチで本ファイル（および `docs/ROADMAP.md`）の該当タスクを `- [ ]` から **`- [-]`（実装中）** に変更してコミット・`git push` し、**Draft PR（下書き PR、またはタイトル先頭 `[WIP]` のオープン PR）** を作成すること。これにより企画ディレクター（Antigravity）が進行状況を検知し競合を回避する。
- **凍結保存ルール（厳守）**：ステップ 3 以降、`src/baseline/`・`baseline.html`・`tests/baseline/`・`src/enhanced/`・`enhanced.html`・`tests/enhanced/` は比較の証拠として **一切変更しないこと**。
- 着手前に `CLAUDE.md`・`docs/SPEC.md`・`docs/UI_DESIGN.md` を必ず確認すること。
- 純粋ロジックは各 `core/` に分離し、Vitest の単体テストを追加すること。
- 実装完了時は検証ログ（`docs/proposals/`）を作成し、`docs/SPEC.md`、本ファイル、`docs/ROADMAP.md` の該当タスクを **`- [x]`** に更新したうえで、`npm run typecheck` / `npm run test` / `npm run build` 成功 → PR マージ → GitHub Actions（確認のみ CI）の成功確認まで行うこと。
