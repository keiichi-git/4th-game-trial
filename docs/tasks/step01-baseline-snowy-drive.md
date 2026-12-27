# ステップ 1（Before：通常版）：基盤構築＆「夜の雪山の町 3D ドライブ」

## このステップの目的
A/B 比較検証の **比較対象となる通常版（Before）** を構築します。
あえて過剰な磨き込みや長時間の作り直しは行わず、**「普通のゲーム要望を受け取ったときの標準的な実装ペース・品質」** で素直に作り切ってください（品質プロンプトを使った徹底的な磨き込みはステップ 2 で行います）。

---

## ゲームの要望（共通ベース要望）

> ブラウザで動く 3D ドライビングゲームを作ってください。
> 小さな車に乗って、夜の雪山の町を走ります。
> PC（キーボード）でもスマホ（タッチ）でも操作でき、サーバー不要で開いてすぐ遊べるようにしてください。

---

## 技術・構成要件

1. **プロジェクト基盤の構築**
   - `package.json`（`typecheck` / `test` / `build` / `dev` / `preview` スクリプト、`three` / `@types/three` / `typescript` / `vite` / `vitest`）
   - `tsconfig.json`（strict モード）
   - `vite.config.ts`：`base: './'` を設定し、マルチページ入力として `index.html` と `baseline.html` をビルド対象にする（`dist/` がどのサブパスでも動くようにする）。
2. **仮の比較ランチャー（`index.html` / `src/launcher/`）**
   - シンプルに「Before（通常版）を遊ぶ（`./baseline.html`）」「After（品質プロンプト追加版：準備中）」の 2 枚カードを並べる。
3. **通常版 3D ドライビングゲーム（`baseline.html` / `src/baseline/`）**
   - Three.js で 3D シーン・小さな車・夜の雪山の町・走行操作を実装する。
   - 車両の移動・ステアリング・境界判定などの純粋ロジックは `src/baseline/core/` に分離し、`tests/baseline/` に Vitest 単体テストを書く。
   - `dt = Math.min(rawDt, 0.05)` クランプ、高 DPI 上限（`Math.min(devicePixelRatio, 2)`）、モバイルの `touch-action: none` / `user-select: none`、44px 以上のタッチボタンを守る。
   - 画面隅に `./index.html` へ戻る控えめなリンクを置く。
4. **検証ログの記録（`docs/proposals/baseline-log.md`）**
   - 開始〜完了までの概算所要時間
   - 実装した内容の概要（車・町・操作・描画の工夫）
   - 動作確認スクリーンショット（`docs/proposals/baseline/` に保存してリンク：PC 画面＋スマホ縦または横）
   - 自動環境で確認できなかった点（実機で確認してほしい点）

---

## 着手〜完了の進行ルール（`CLAUDE.md` 準拠）

1. **着手前（必須）**：作業ブランチを作成し、`docs/tasks/README.md` と `docs/ROADMAP.md` のステップ 1 を `- [-]` に更新して push、Draft PR（`[WIP] ステップ1（Before）：基盤構築＆通常版3Dドライブ`）を作成する。
2. 実装・単体テスト・スクリーンショット確認を行う。
3. 完了時：`docs/proposals/baseline-log.md` を作成し、`docs/tasks/README.md` と `docs/ROADMAP.md` を `- [x]` に更新、`npm run typecheck` / `npm run test` / `npm run build` すべて成功を確認して PR を Ready → マージ → GitHub Actions（`ci.yml`）の成功を確認してオーナーへ日本語で報告する。
