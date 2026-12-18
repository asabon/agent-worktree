# agent-worktree

[![GitHub Release](https://img.shields.io/github/v/release/asabon/agent-worktree)](https://github.com/asabon/agent-worktree/releases)
[![License: MIT](https://img.shields.io/github/license/asabon/agent-worktree)](LICENSE)
![Platform](https://img.shields.io/badge/Platform-Windows%20%7C%20macOS%20%7C%20Linux-0078D4)
![Node.js](https://img.shields.io/badge/Node.js-18%2B-339933?logo=node.js&logoColor=white)
[![skills.sh](https://img.shields.io/badge/skills.sh-agent--worktree-181717)](https://skills.sh)

**English** | [日本語](README.ja.md)

An AI agent skill that isolates each task or session in its own `git worktree` under `.worktrees/`, supporting automatic session/branch tracking, resumption, and post-merge cleanup across **Windows, macOS, and Linux**.

> [!TIP]
> **How it works in practice**: You don't run `wt.mjs` commands manually during normal work. Once installed, your AI agent reads `SKILL.md` and manages worktrees behind the scenes while you converse normally.

## Requirements

- **OS**: Windows, macOS, or Linux
- **Required Tools**:
  - Git
  - Node.js 18+ *(Runs the bundled zero-dependency `wt.mjs` CLI and `npx skills add`)*
- **Supported AI Agents**: Google Antigravity, Claude Code, Codex, Copilot CLI, and other `SKILL.md`-compatible agents
- **Optional (Windows)**: PowerShell 5.1 / 7+ *(Only needed for the backward-compatible `wt.ps1` wrapper or `scripts/deploy.ps1`)*

## Installation

Install the skill using the [skills CLI](https://skills.sh) (`npx`):

```sh
# Interactive mode to choose target agents and install scope (global / project-local)
npx skills add asabon/agent-worktree

# Example: install globally for Google Antigravity
npx skills add asabon/agent-worktree -a antigravity -g
```

## Quick Start (How to Use)

After installing the skill, you interact with your AI agent in natural language. The agent handles `git worktree` creation, directory switching, tracking, and cleanup automatically.

### 1. Triggering the Skill

Choose either way to have your AI agent use `agent-worktree`:

- **Option A — Mention it in your prompt**
  - e.g. *"Use `agent-worktree` to add user authentication."*
  - e.g. *"Resume the `feat/user-auth` worktree and fix the validation error."*
  - e.g. *"Clean up merged worktrees with `agent-worktree`."*
- **Option B — Auto-apply via `AGENTS.md` / `CLAUDE.md` (Recommended)**
  Add a short instruction to your repository's `AGENTS.md` or `CLAUDE.md` so the agent always checks `agent-worktree` before editing files:

  ```markdown
  ## Workspace Rules
  - Never edit files directly on `main`.
  - Before making code or file changes, consult the `agent-worktree` skill to isolate the task in a dedicated worktree (or a topic branch if working in the main tree).
  ```

### 2. Typical Workflow (What Happens in Chat)

1. **Starting a new task**:
   - You ask the AI to implement a feature or fix a bug.
   - The AI checks for an existing worktree, then asks:
     > *"Would you like to create a dedicated worktree to isolate the workspace for this task, or work directly in the main tree (by creating and switching to a topic branch)?"*
   - When you choose worktree isolation, the AI creates `.worktrees/<sanitized-branch-name>`, moves into it, and implements, tests, and commits your changes there—leaving your main working tree clean.
2. **Resuming work later**:
   - In the same session (or a new session), ask the AI to continue working on the task or branch.
   - Agents that expose a Conversation/Session ID (such as Antigravity) automatically locate the linked worktree via `--session-id`; other agents (such as Claude Code, Codex, or Copilot CLI) locate it by `--branch`.
3. **Cleaning up after merge**:
   - Once your PR is merged, tell the AI: *"The PR is merged, please clean up the worktree."*
   - Note: `cleanup --merged` checks local `git branch --merged` and skips active session-linked or squash-merged worktrees by default, so telling the AI the branch name (which runs `cleanup --branch <branch>`) is the most reliable way after a squash merge.

## Features

- **Cross-Platform & Zero-Dependency CLI**: Bundles `wt.mjs` (Node.js 18+) inside the skill directory with a backward-compatible `wt.ps1` wrapper on Windows.
- **Safe Isolation**: Creates worktrees under `.worktrees/<sanitized-name>` (gitignored) at the repository root so everything stays within your workspace scope.
- **Automatic Session & Branch Tracking**: Links Conversation/Session IDs to worktrees when supported by the host agent (`current` / `resume`), and seamlessly falls back to branch-based management (`--branch`) on agents without session IDs.
- **Safe Cleanup**: Batch-removes merged worktrees (`cleanup --merged`) while protecting active session-linked worktrees unless `--force` is passed, or removes a specific worktree (`cleanup --branch <branch>`).

## Directory Structure

```text
agent-worktree/                         # [Skill Development Repository]
├── .agents/                            # Repository development skills
│   └── skills/
│       ├── prepare-release/SKILL.md    # Release preparation skill
│       └── publish-release/SKILL.md    # Release publishing skill
├── .gitignore                          # Excludes "/.worktrees/"
├── AGENTS.md                           # Agent instructions for this repository
├── CHANGELOG.md                        # Version history
├── package.json                        # Scripts & version management
├── README.md                           # This document (English)
├── README.ja.md                        # Documentation (Japanese)
├── scripts/
│   └── deploy.ps1                      # Local deploy script for Antigravity (Windows)
└── skills/
    └── agent-worktree/               # [Distributable Skill Package]
        ├── SKILL.md                    # Skill definition & agent instructions
        └── scripts/
            ├── wt.mjs                  # Core cross-platform CLI (Node.js 18+)
            ├── wt.ps1                  # Backward-compatible PowerShell wrapper
            └── wt.test.mjs             # Unit/integration tests (node --test)
```

---

## Manual CLI Reference (Optional)

You normally don't need to run these commands yourself, as the AI agent resolves `$WT` and executes `wt.mjs` automatically. Use this section when inspecting worktrees manually, debugging, or cleaning up outside an AI session.

Set `WT` to the installed `wt.mjs` path (for example):

```sh
# macOS / Linux / Git Bash (example: global .agents install)
WT="$HOME/.agents/skills/agent-worktree/scripts/wt.mjs"
# or Antigravity global install:
# WT="$HOME/.gemini/antigravity/skills/agent-worktree/scripts/wt.mjs"
```

```powershell
# Windows PowerShell (example: global .agents install)
$WT = "$HOME\.agents\skills\agent-worktree\scripts\wt.mjs"
# or Antigravity global install:
# $WT = "$HOME\.gemini\antigravity\skills\agent-worktree\scripts\wt.mjs"
```

```sh
# 1. Check the worktree linked to a session ID
node "$WT" current --session-id "<conversation-id>"

# 2. List all active worktrees and linked sessions
node "$WT" list

# 3. Create a new isolated worktree (omit --session-id for branch-only tracking)
node "$WT" create --branch "feat/my-new-feature" --session-id "<conversation-id>"

# 4. Resume an existing worktree by session ID or branch name
node "$WT" resume --session-id "<conversation-id>"
node "$WT" resume --branch "feat/my-new-feature"

# 5. Clean up a specific branch worktree (recommended for session-linked or squash-merged branches)
node "$WT" cleanup --branch "feat/my-new-feature"

# 6. Batch-remove merged worktrees (checks local --base ref, default: main)
node "$WT" cleanup --merged
```

> [!NOTE]
> `wt.mjs` accepts both POSIX-style (`--branch`, `--session-id`, `--merged`, `--base`, `--force`) and PowerShell-style (`-Branch`, `-SessionId`, `-Merged`, `-Base`, `-Force`) options. On Windows, `wt.ps1` is also preserved as a backward-compatible wrapper around `wt.mjs`.

---

## Development & Release (For Contributors)

### Running Tests & Lint

```sh
# Run the test suite (zero external dependencies)
npm test

# Install devDependencies (oxlint) and run lint
npm ci
npm run lint
```

### Local Deployment to Antigravity (Windows)

If you clone this repository to modify or test the skill itself, you can deploy directly to `~/.gemini/config/skills/agent-worktree` using `scripts/deploy.ps1`:

> [!NOTE]
> If you also installed via `npx skills add -g`, remove the unused copy (e.g. `~/.gemini/config/skills/agent-worktree`) to avoid referencing an outdated script. Because `SKILL.md` prioritizes the repository-local `skills/agent-worktree/scripts/wt.mjs`, working inside this repository always runs the local version.

```powershell
# 1. Deploy the latest committed state
.\scripts\deploy.ps1

# 2. Include uncommitted changes (WIP) for immediate testing
.\scripts\deploy.ps1 -Wip

# 3. Check deployment status (version, commit hash, timestamp)
.\scripts\deploy.ps1 -Status

# 4. Dry-run simulation
.\scripts\deploy.ps1 -DryRun
```

### Release Skills

This repository includes skills under `.agents/skills/` for managing versioning and releases alongside an AI agent:

- **`prepare-release` skill**: Analyzes commits since the last tag, bumps versions (`package.json`, `SKILL.md`, `CHANGELOG.md`), creates a GitHub Draft Release, and opens a release PR.
- **`publish-release` skill**: After the release PR is merged, pushes the release tag, publishes the GitHub Release, and deploys the latest version to the Antigravity global environment via `deploy.ps1`.
