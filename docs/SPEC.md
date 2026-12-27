# SPEC — 4th-game-trial 仕様書

このドキュメントは現在の実装仕様の正（Single Source of Truth）です。
各ステップ完了時は、Claude Code 側で該当セクションを最新化してください（※ただしステップ 2 の担当者がステップ 1 の実装詳細に引っ張られないよう、Before / After の実装詳細はそれぞれのログ `docs/proposals/baseline-log.md` / `docs/proposals/enhanced-log.md` に記録する）。

---

## 1. プロジェクト概要

- **タイトル**：4th-game-trial（品質プロンプト A/B 検証：夜の雪山の町 3D ドライブ）
- **目的**：同じ 3D ゲーム要望に対し、通常プロンプト（Before）と品質追求プロンプト追加版（After）の仕上がりを同一リポジトリ内でフェアに比較検証する。
- **動作環境**：PC ブラウザ / スマートフォンブラウザ（公開先は `https://k1-log.com/games/` の下を想定。相対パス `base: './'` でどのサブパスでも動作・サーバー不要）
- **技術スタック**：TypeScript + Vite（マルチページ） + Vitest + Three.js

---

## 2. 共通ベース要望（Before / After 共通）

ステップ 1（Before）とステップ 2（After）のどちらにも、以下の同一のゲーム要望を与える：

> ブラウザで動く 3D ドライビングゲームを作ってください。
> 小さな車に乗って、夜の雪山の町を走ります。
> PC（キーボード）でもスマホ（タッチ）でも操作でき、サーバー不要で開いてすぐ遊べるようにしてください。

---

## 3. ページ構成・ディレクトリ設計（マルチページ・完全独立）

Before と After が互いにコード・スタイル・アセットを干渉させないよう、明確にディレクトリを分離する。

- `index.html` / `src/launcher/`：比較ランチャー画面（Before と After の起動リンク・比較情報）
- `baseline.html` / `src/baseline/`：**Before（通常版）** — ステップ 1 で構築
  - `src/baseline/core/`：純粋 TS ロジック（Vitest テスト対象）
- `enhanced.html` / `src/enhanced/`：**After（品質プロンプト追加版）** — ステップ 2 でゼロから構築（`src/baseline/` 参照禁止）
  - `src/enhanced/core/`：純粋 TS ロジック（Vitest テスト対象）
- `tests/baseline/`：Before 用の単体テスト
- `tests/enhanced/`：After 用の単体テスト
- `docs/proposals/`：
  - `baseline-log.md`（＋ `baseline/` スクショ）：Before の所要時間・実装概要・スクショ
  - `enhanced-log.md`（＋ `enhanced/` スクショ）：After の参考資料調査・初期版→改善→独立審査→最終版の進化ログ・スクショ・残課題

---

## 4. 共通の操作・技術要件

- **PC 操作**：キーボード（矢印キーまたは WASD で前後・左右ステアリング、必要ならブレーキ／カメラ切替／リセット等）
- **スマホ操作**：画面上のタッチ操作（左右・アクセル／ブレーキ等）で親指だけで運転できること。`touch-action: none` / `user-select: none` 必須。
- **ビルド互換**：`vite.config.ts` で `base: './'` とマルチページ入力（`index.html`, `baseline.html`, `enhanced.html`）を設定する（ステップ 1 時点では `index.html` と `baseline.html` を登録し、ステップ 2 で `enhanced.html` を追加する）。
- **実装状況**：ステップ 1 完了（`index.html` の仮ランチャーと `baseline.html`）。ステップ 2 完了（`enhanced.html`「雪灯りドライブ」。ランチャーの After カードから起動できる）。
- **戻り導線**：`baseline.html` / `enhanced.html` には、比較ランチャー（`./index.html`）へ戻る控えめなリンクを置く。
