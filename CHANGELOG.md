# Changelog

すべての注目すべき変更はこのファイルに記録されます。
フォーマットは [Keep a Changelog](https://keepachangelog.com/ja/1.1.0/) に基づき、
バージョン管理は [Semantic Versioning](https://semver.org/lang/ja/) に準拠しています。

---

## [v0.2.0] - 2026-12-19

### 🚀 新機能 / Features
- **クロスプラットフォーム & 複数 AI エージェント対応 (`wt.mjs`)**: Node.js CLI (`skills/agent-worktree/scripts/wt.mjs`) を導入し、Windows に加えて macOS / Linux および複数の AI エージェントをサポート (#16)。`wt.ps1` は `wt.mjs` への薄いラッパーへ整理。
- **`.worktrees/.gitignore` の自動生成**: リポジトリ直下の `.gitignore` を変更せず、`.worktrees/.gitignore` を使って worktree 作業領域を無視する方式へ変更 (#9)。

### 🔧 リファクタリング・仕様変更 / Refactoring & Changes
- **リポジトリ・スキル名称を `agent-worktree` へリネーム**: `worktree-isolate` から `agent-worktree` へ名称を統一 (#6)。
- **PR 責務と `gh` CLI 依存の削除**: `agent-worktree` の責務を git worktree によるセッション隔離に特化させ、PR 作成・確認や `gh` CLI 依存を削除 (#13)。

### 🐛 バグ修正・改善 / Bug Fixes & Improvements
- **worktree 内からのメインルート解決修正**: `Get-RepoRoot` が worktree 内から実行された場合でも常にメインリポジトリのルートを返すよう修正 (#5)。
- **スクリプトの安全性改善**: `wt.ps1` の安全性向上および `SKILL.md` のスクリプトパス解決を改善 (#4)。

### 📚 ドキュメント・CI / Documentation & Chores
- **日英バイリンガル README とドキュメント整備**: `README.md` / `README.ja.md` の追加・刷新、スキルおよびリポジトリドキュメントの英語標準化、`package.json` の説明更新 (#8, #10, #11, #21, #22, #23, #24)。
- **CI・自動化ワークフロー整備**: `ci.yml`、`ai-review-status.yml`、Dependabot 設定の追加および GitHub Actions のアップデート (#3, #17, #18, #19, #20)。

## [v0.1.0] - 2026-11-08

### 🚀 新機能 / Features
- **セッションごとの Git Worktree 隔離**: AI エージェントの作業環境をメインブランチから隔離し、リポジトリ直下の `.worktrees/<branch-name>` 配下で安全に並行作業を行う仕組みを実装。
- **セッション自動追跡**: AI の Conversation ID と worktree を紐付け管理（`.worktrees/.sessions.json`）。セッション切り替え時でも `current` コマンドで作業環境を即座に自動特定。
- **レビュー指摘対応 (Resume)**: PR 作成後も worktree 環境を保持し、指摘が入った際は `resume` で即座に修正作業を再開可能。
- **安全なクリーンアップ**: PR マージ後にマージ済みの環境を一括削除する `cleanup -Merged` を提供。
- **作業前確認フロー**: 新規タスク開始時、エージェントが勝手に作業せず、ユーザーに「worktree を作成して隔離するか、メインツリーで作業するか」を確認するガイドラインを整備。
- **グローバルデプロイ機能 (`deploy.ps1`)**: スキル本体を Antigravity のグローバルスキル領域（`~/.gemini/config/skills/worktree-isolate`）にデプロイし、PC 内の全プロジェクトから利用可能にするスクリプトを提供。

