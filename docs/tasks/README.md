# 実装タスク指示書一覧（Claude Code 向け）

このフォルダには、オーナーと Antigravity（企画ディレクター役）で決定した検証用タスク指示書を順番に置いてあります。

## 使い方（オーナー向け・フェアに比較するコツ）

1. まず Claude Code に **ステップ 1（Before：通常版）** を依頼します：
   > `docs/tasks/step01-baseline-snowy-drive.md` を読んで実装してください。
2. ステップ 1 の PR マージが完了したら、**必ず新しいチャット（セッション）を開いて** **ステップ 2（After：品質プロンプト追加版）** を依頼してください（前の会話履歴が混ざらないようにするため）：
   > `docs/tasks/step02-enhanced-snowy-drive.md` を読んで実装してください。
3. 両方がそろったら、オーナー＆Antigravity で遊び比べて振り返り、ステップ 3（比較ランチャー仕上げ）へ進みます。

## タスク一覧（`[ ]` 未着手 ／ `[-]` 🚧 実装中 ／ `[x]` 完了）

- [x] **ステップ 1（Before）**：[基盤構築＆通常版「夜の雪山の町 3D ドライブ」](./step01-baseline-snowy-drive.md)
- [x] **ステップ 2（After）**：[品質プロンプト追加版「夜の雪山の町 3D ドライブ」（ゼロから独立構築）](./step02-enhanced-snowy-drive.md)
- [ ] **ステップ 3（仕上げ）**：比較ランチャー画面の整備＆検証まとめ・公開仕上げ（※ステップ 2 完了後に指示書作成）

---

## Claude Code 向け共通ルール
- **着手時のステータス共有（必須）**：実装を始める前に、まず作業ブランチで本ファイル（および `docs/ROADMAP.md`）の該当タスクを `- [ ]` から **`- [-]`（実装中）** に変更してコミット・`git push` し、**Draft PR（下書き PR、またはタイトル先頭 `[WIP]` のオープン PR）** を作成すること。これにより企画ディレクター（Antigravity）が進行状況を検知し競合を回避する。
- 着手前に `CLAUDE.md`・`docs/SPEC.md`・`docs/UI_DESIGN.md` を必ず確認すること。
- **ステップ 2 の独立性ルール（厳守）**：ステップ 2 では `src/baseline/`・`baseline.html`・`tests/baseline/`・`docs/proposals/baseline-log.md` を一切参照しないこと。
- 純粋ロジックは各 `core/` に分離し、Vitest の単体テストを追加すること。
- 実装完了時は検証ログ（`docs/proposals/`）を作成し、`docs/SPEC.md`、本ファイル、`docs/ROADMAP.md` の該当タスクを **`- [x]`** に更新したうえで、`npm run typecheck` / `npm run test` / `npm run build` 成功 → PR マージ → GitHub Actions（確認のみ CI）の成功確認まで行うこと。
