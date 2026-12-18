# agent-worktree

[![GitHub Release](https://img.shields.io/github/v/release/asabon/agent-worktree)](https://github.com/asabon/agent-worktree/releases)
[![License: MIT](https://img.shields.io/github/license/asabon/agent-worktree)](LICENSE)
![Platform](https://img.shields.io/badge/Platform-Windows%20%7C%20macOS%20%7C%20Linux-0078D4)
![Node.js](https://img.shields.io/badge/Node.js-18%2B-339933?logo=node.js&logoColor=white)
[![skills.sh](https://img.shields.io/badge/skills.sh-agent--worktree-181717)](https://skills.sh)

[English](README.md) | **日本語**

AI エージェントのタスク・セッションごとに `.worktrees/` 配下へ専用の `git worktree` を作成して作業環境を安全に隔離し、セッション／ブランチ追跡、作業再開、マージ後のクリーンアップまでを支援する Skill です（**Windows / macOS / Linux** 対応）。

> [!TIP]
> **使い方のポイント**: 普段の作業で人間が `wt.mjs` コマンドを手打ちする必要はありません。スキルをインストールすれば、あとは **AI エージェントと普通に会話するだけで**、AI が `SKILL.md` を読んで裏側で自動的に worktree を管理します。

## 対応環境・前提条件

- **OS**: Windows / macOS / Linux
- **必要なツール**:
  - Git
  - Node.js 18+ *(同梱の依存ゼロ CLI `wt.mjs` の実行、および `npx skills add` に使用)*
- **対応 AI エージェント**: Google Antigravity、Claude Code、Codex、Copilot CLI など `SKILL.md` に対応したエージェント
- **任意（Windows のみ）**: PowerShell 5.1 / 7+ *(後方互換ラッパー `wt.ps1` や開発用の `scripts/deploy.ps1` を使う場合のみ)*

## インストール方法

[skills CLI](https://skills.sh)（`npx`）を使ってインストールします。

```sh
# 対話形式で対象エージェントやインストール先（グローバル / プロジェクトローカル）を選ぶ場合
npx skills add asabon/agent-worktree

# 例: Google Antigravity のグローバル環境へインストール
npx skills add asabon/agent-worktree -a antigravity -g
```

## クイックスタート（使い方）

インストール後は、AI エージェントに対して普段どおり日本語や英語で依頼するだけで利用できます。worktree の作成・移動・追跡・削除は AI が実行します。

### 1. スキルを発動させる方法

次のどちらかの方法で AI エージェントに `agent-worktree` を使わせます。

- **方法 A — 会話の中で明示して頼む**
  - 例: 「`agent-worktree` を使ってユーザー認証機能を追加して」
  - 例: 「`feat/user-auth` の worktree を再開してバリデーションエラーを直して」
  - 例: 「`agent-worktree` でマージ済みの worktree を片付けて」
- **方法 B — `AGENTS.md` / `CLAUDE.md` に書いて常時適用する（推奨）**
  プロジェクトの `AGENTS.md` や `CLAUDE.md` に以下のようなルールを書いておくと、毎回指示しなくてもファイル変更前に AI が自動で `agent-worktree` を参照するようになります。

  ```markdown
  ## Workspace Rules
  - `main` ブランチで直接ファイルを編集しないこと。
  - コードやファイルを変更する作業を始める前に `agent-worktree` スキルを参照し、専用の worktree で作業を隔離すること（メインツリーで作業する場合もトピックブランチを作成すること）。
  ```

### 2. 実際の利用イメージ（会話の流れ）

1. **新しい作業を始めるとき**
   - AI に機能追加やバグ修正を依頼します。
   - AI は既存の worktree を確認したうえで、次のように尋ねてきます。
     > 「このタスク用に専用の worktree を作成して作業環境を隔離しますか？ それともメインツリー上でトピックブランチを作成して直接作業しますか？」
   - worktree 隔離を選ぶと、AI が `.worktrees/<ブランチ名>` を作成してその中に移動し、実装・テスト・コミットを行います。メインの作業ツリーは汚されません。
2. **後から作業を再開するとき**
   - 同じセッション、または別セッションで続きの作業や PR レビュー修正を依頼します。
   - Conversation ID / Session ID を持つエージェント（Antigravity など）では `--session-id` で紐付いた worktree を自動特定し、Session ID を持たないエージェント（Claude Code / Codex / Copilot CLI など）では `--branch` を指定して再開します。
3. **PR マージ後にお掃除するとき**
   - PR をマージしたら AI に「PR をマージしたので worktree を片付けて」と伝えます。
   - ※ `cleanup --merged` はローカルの `git branch --merged` を参照し、アクティブなセッション紐付き worktree や squash merge 済みブランチはデフォルトでスキップします。squash merge 後などはブランチ名を指定して片付ける（`cleanup --branch <branch>`）のが確実です。

## 特徴

- **クロスプラットフォーム＆依存ゼロ**: コア CLI（`wt.mjs`, Node.js 18+）をスキル内に同梱。Windows 向けには後方互換ラッパー `wt.ps1` も維持しています。
- **安全な隔離**: リポジトリ直下の `.worktrees/<サニタイズ済みブランチ名>`（`.gitignore` 対象）に worktree を作成するため、ワークスペース外へ散らかりません。
- **セッション／ブランチ追跡**: ホストエージェントが Session ID を公開する場合は ID と紐付けて自動特定（`current` / `resume`）し、公開しないエージェントでもブランチ名ベース（`--branch`）で同様に管理できます。
- **安全なクリーンアップ**: マージ済み環境の一括削除（`cleanup --merged`、セッション紐付きは `--force` なしでは保護）と、個別指定削除（`cleanup --branch <branch>`）の両方をサポートします。

## ディレクトリ構成

```text
agent-worktree/                         # 【スキル開発リポジトリ】
├── .agents/                            # リポジトリ開発用スキル
│   └── skills/
│       ├── prepare-release/SKILL.md    # リリース準備スキル
│       └── publish-release/SKILL.md    # リリース公開スキル
├── .gitignore                          # "/.worktrees/" を除外設定
├── AGENTS.md                           # 本リポジトリ開発用エージェント指示書
├── CHANGELOG.md                        # バージョン履歴
├── package.json                        # スクリプト・バージョン管理
├── README.md                           # ドキュメント（英語）
├── README.ja.md                        # 本ドキュメント（日本語）
├── scripts/
│   └── deploy.ps1                      # Antigravity ローカルデプロイスクリプト（Windows）
└── skills/
    └── agent-worktree/               # 【配布・デプロイされるスキル本体】
        ├── SKILL.md                    # スキル定義・エージェント向け実行手順
        └── scripts/
            ├── wt.mjs                  # コア CLI（Node.js 18+ / クロスプラットフォーム）
            ├── wt.ps1                  # 後方互換 PowerShell ラッパー
            └── wt.test.mjs             # ユニット／統合テスト（node --test）
```

---

## 手動 CLI リファレンス（任意・デバッグや手動お掃除用）

通常は AI エージェントが `$WT` のパスを自動解決して `wt.mjs` を実行するため、人間が手動で叩く必要はありません。状態確認や手動でのクリーンアップを行いたい場合のみ利用してください。

インストール先に応じて `WT` に `wt.mjs` のパスを設定します（例）：

```sh
# macOS / Linux / Git Bash（例: グローバル .agents インストール）
WT="$HOME/.agents/skills/agent-worktree/scripts/wt.mjs"
# Antigravity グローバル環境の場合:
# WT="$HOME/.gemini/antigravity/skills/agent-worktree/scripts/wt.mjs"
```

```powershell
# Windows PowerShell（例: グローバル .agents インストール）
$WT = "$HOME\.agents\skills\agent-worktree\scripts\wt.mjs"
# Antigravity グローバル環境の場合:
# $WT = "$HOME\.gemini\antigravity\skills\agent-worktree\scripts\wt.mjs"
```

```sh
# 1. セッションに紐づく作業ツリーの確認
node "$WT" current --session-id "<conversation-id>"

# 2. 現在の Worktree 一覧を表示
node "$WT" list

# 3. 新しい作業環境を作成（Session ID がない環境では --session-id を省略）
node "$WT" create --branch "feat/my-new-feature" --session-id "<conversation-id>"

# 4. 作業再開（セッション ID またはブランチ名で指定）
node "$WT" resume --session-id "<conversation-id>"
node "$WT" resume --branch "feat/my-new-feature"

# 5. 個別削除（セッション紐付き・squash merge 済みブランチに推奨）
node "$WT" cleanup --branch "feat/my-new-feature"

# 6. マージ済み Worktree の一括削除（ローカルの --base 参照を確認、デフォルト: main）
node "$WT" cleanup --merged
```

> [!NOTE]
> `wt.mjs` は POSIX 形式（`--branch`, `--session-id`, `--merged`, `--base`, `--force`）と PowerShell 形式（`-Branch`, `-SessionId`, `-Merged`, `-Base`, `-Force`）の両方のオプションを受け付けます。Windows では `wt.ps1` も後方互換ラッパーとして引き続き利用できます。

---

## リポジトリ開発・リリース運用（コントリビューター向け）

### テストと Lint の実行

```sh
# テスト実行（外部依存なし）
npm test

# devDependencies (oxlint) を入れて Lint 実行
npm ci
npm run lint
```

### 開発中のローカルデプロイ（Windows / Antigravity）

本リポジトリを clone してスキル自体を改修・検証する場合は、`scripts/deploy.ps1` を使って手元の Antigravity 環境（`~/.gemini/config/skills/agent-worktree`）へ直接デプロイできます。

> [!NOTE]
> `npx skills add -g` によるインストールと併用している場合は、古いスクリプトが参照されるのを防ぐため、不要になった側のディレクトリ（例: `~/.gemini/config/skills/agent-worktree`）を削除して運用してください。なお、`SKILL.md` のスクリプト解決はリポジトリローカルの `skills/agent-worktree/scripts/wt.mjs` を最優先するため、本リポジトリ内での開発時は常にローカル版が実行されます。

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

- **`prepare-release` スキル**: 直前タグからのコミット解析、バージョン更新（`package.json`, `SKILL.md`, `CHANGELOG.md`）、GitHub Draft Release 作成、リリース PR 発行までを自動実行します。
- **`publish-release` スキル**: PR マージ後にリリースタグの push、GitHub Release の正式公開、および `deploy.ps1` による Antigravity グローバル環境への最新版デプロイを自動実行します。
