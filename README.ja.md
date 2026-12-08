# agent-worktree

[![GitHub Release](https://img.shields.io/github/v/release/asabon/agent-worktree)](https://github.com/asabon/agent-worktree/releases)
[![License: MIT](https://img.shields.io/github/license/asabon/agent-worktree)](LICENSE)
![Platform](https://img.shields.io/badge/Platform-Windows%20%7C%20PowerShell-0078D4?logo=powershell&logoColor=white)
![Antigravity](https://img.shields.io/badge/Agent-Google%20Antigravity-4285F4?logo=google&logoColor=white)
[![skills.sh](https://img.shields.io/badge/skills.sh-agent--worktree-181717)](https://skills.sh)

[English](README.md) | **日本語**

AI エージェントのセッションごとに `git worktree` を用いて作業環境を安全に隔離し、セッション追跡・作業再開・マージ後のクリーンアップまでを支援する Skill です。

> [!NOTE]
> **現在の対応環境**: 本バージョンは **Windows + Google Antigravity** に最適化されています。（macOS/Linux や Claude Code 等への対応は順次拡張予定です）

## 対応環境・前提条件

- **OS**: Windows (PowerShell 5.1 / PowerShell 7+)
- **AI ツール**: Google Antigravity (Antigravity IDE / Antigravity 2.0)
- **必要なツール**: 
  - Git
  - Node.js / npm（※ `npx skills add` によるインストールを利用する場合）

## 特徴

- **スキル単体で自己完結**: コアスクリプト（`wt.ps1`）をスキルフォルダ内に内包しているため、他プロジェクトやグローバル環境への持ち運びが容易。
- **ワンコマンドで導入可能**: `npx skills add asabon/agent-worktree` により、PC 全体のグローバル環境や各プロジェクトへ簡単にインストール可能。
- **安全な隔離**: リポジトリ直下の `.worktrees/<branch-name>`（`.gitignore` 対象）に worktree を作成するため、Antigravity のワークスペーススコープ内で安全に動作。
- **セッション自動追跡**: AI の Conversation ID と worktree を紐付け管理。セッション切り替え時でも自分の環境を即座に自動特定（`current` / `resume`）。
- **作業の再開 (Resume)**: worktree を保持したまま、別セッションや追加修正のために即座にその環境で作業を再開可能。
- **安全なクリーンアップ**: `git branch --merged` を用いてマージ済みの環境を一括削除（`cleanup -Merged`）。アクティブなセッションが紐付く worktree は `-Force` 指定時を除き保護されます。（※ squash merge されたブランチは先端コミットがベースブランチの祖先にならないため `cleanup -Merged` ではスキップされます。squash merge 済みやセッション紐付き worktree の削除には `cleanup -Branch <branch>` を使用してください。）

## ディレクトリ構成

```text
agent-worktree/                         # 【スキル開発リポジトリ】
├── .agents\                            # リポジトリ開発用ハーネス
│   └── skills\
│       ├── prepare-release\SKILL.md    # リリース準備スキル
│       └── publish-release\SKILL.md    # リリース公開スキル
├── .gitignore                          # "/.worktrees/" を除外設定
├── AGENTS.md                           # 本リポジトリ開発用エージェント指示書
├── CHANGELOG.md                        # バージョン履歴
├── package.json                        # バージョン管理
├── README.md                           # ドキュメント（英語）
├── README.ja.md                        # 本ドキュメント（日本語）
├── scripts\
│   └── deploy.ps1                      # Antigravity グローバルスキルへのデプロイスクリプト
└── skills\
    └── agent-worktree\               # 【配布・デプロイされるスキル本体】
        ├── SKILL.md                    # Antigravity 用 Skill 定義 (metadata.version)
        └── scripts\
            └── wt.ps1                  # コア実行スクリプト（セッション追跡・worktree操作）
```

---

## インストール方法

[skills CLI](https://skills.sh)（`npx`）を使ってインストールできます。

```powershell
# Antigravity のグローバル環境へインストール（すべてのプロジェクトで利用可能）
npx skills add asabon/agent-worktree -a antigravity -g

# 対話形式でエージェントやインストール先（グローバル / プロジェクトローカル）を選ぶ場合
npx skills add asabon/agent-worktree
```

---

## ワークフローと使い方

### ワークフローの概要

1. **環境確認**: セッション開始時に `current -SessionId <id>` で既存環境の有無を確認。
2. **作業場所の選択**: 既存環境がなくコード変更を伴う場合は、ユーザーに worktree 隔離かメインツリー作業かを確認。
3. **作業とコミット**: worktree 内で実装・テスト・コミットを行う（worktree はセッションを跨いで保持）。
4. **お掃除**: ブランチのマージ後に `cleanup -Branch <branch>`（セッション紐付き・squash merge 済みブランチに推奨）または `cleanup -Merged` で不要な環境を安全に削除。（※ `cleanup -Merged` はローカルのベース参照を確認するため、リモート側でのみマージされている場合はスキップされることがあります。事前にローカルのベースブランチを更新するか、`-Base origin/main` のように最新の参照を指定してください。）

### スクリプトのコマンド一覧

インストール方法に応じて `$WT` を指定してください（AI エージェントが実行する際は `SKILL.md` 内のフォールバックで自動解決されます）：

`npx skills add -a antigravity -g` でインストールした場合：

```powershell
$WT = "$HOME\.gemini\antigravity\skills\agent-worktree\scripts\wt.ps1"
```

`scripts/deploy.ps1` でローカルデプロイした場合（コントリビューター向け）：

```powershell
$WT = "$HOME\.gemini\config\skills\agent-worktree\scripts\wt.ps1"
```

```powershell
# 1. セッションに紐づく作業ツリーの確認
powershell -File $WT current -SessionId "<conversation-id>"

# 2. 新しい作業環境を作成（セッションID紐付け）
powershell -File $WT create -Branch "feat/my-new-feature" -SessionId "<conversation-id>"

# 3. 現在の Worktree 一覧を表示
powershell -File $WT list

# 4. 作業再開（別セッションや追加修正など）
powershell -File $WT resume -SessionId "<conversation-id>"
# または
powershell -File $WT resume -Branch "feat/my-new-feature"

# 5. クリーンアップ
powershell -File $WT cleanup -Merged
# または個別削除
powershell -File $WT cleanup -Branch "feat/my-new-feature"
```

## リポジトリ開発・リリース運用（コントリビューター向け）

### 開発中のローカルデプロイ (`deploy.ps1`)

本リポジトリを clone してスキル自体を改修・検証する場合は、`scripts/deploy.ps1` を使って手元の Antigravity 環境（`~/.gemini/config/skills/agent-worktree`）へ直接デプロイできます。

> [!NOTE]
> `npx skills add -g` によるインストールと併用している場合は、古いスクリプトが参照されるのを防ぐため、不要になった側のディレクトリ（例: `~/.gemini/config/skills/agent-worktree`）を削除して運用してください。なお、`SKILL.md` のスクリプト解決はリポジトリローカル版を最優先するため、本リポジトリ内での開発時は常にリポジトリ内の `wt.ps1` が実行されます。

```powershell
# 1. 最新のコミット状態をデプロイ
.\scripts\deploy.ps1

# 2. 開発中の未コミット変更（WIP）も含めて即座に反映・検証したい場合
.\scripts\deploy.ps1 -Wip

# 3. デプロイ状態（バージョン、コミットハッシュ、日時）を確認
.\scripts\deploy.ps1 -Status

# 4. シミュレーション（Dry-run）
.\scripts\deploy.ps1 -DryRun
```

### リリース運用スキル

本リポジトリでは、AI エージェントと協調してバージョン管理・リリース作業を行うためのスキルが `.agents/skills/` に常備されています：

- **`prepare-release` スキル**:
  - 「リリース準備して」と指示することで、直前タグからのコミット解析、バージョン更新（`package.json`, `SKILL.md`, `CHANGELOG.md`）、GitHub Draft Release 作成、リリース PR 発行までを自動実行。
- **`publish-release` スキル**:
  - PR マージ後に「公開して」と指示することで、リリースタグの push、GitHub Release の正式公開、および `deploy.ps1` による Antigravity グローバル環境への最新版デプロイを自動実行。

## 今後の拡張予定
- macOS / Linux 向けの Bash スクリプト（`scripts/wt.sh`）の追加
- Claude Code / Cursor などの他エージェント向けプリセット設定
