# agent-worktree

[![GitHub Release](https://img.shields.io/github/v/release/asabon/agent-worktree)](https://github.com/asabon/agent-worktree/releases)
[![License: MIT](https://img.shields.io/github/license/asabon/agent-worktree)](LICENSE)
![Platform](https://img.shields.io/badge/Platform-Windows%20%7C%20PowerShell-0078D4?logo=powershell&logoColor=white)
![Antigravity](https://img.shields.io/badge/Agent-Google%20Antigravity-4285F4?logo=google&logoColor=white)
[![skills.sh](https://img.shields.io/badge/skills.sh-agent--worktree-181717)](https://skills.sh)

**English** | [日本語](README.ja.md)

An AI agent skill that isolates each session's workspace using `git worktree`, supporting automatic session tracking, resumption, and post-merge cleanup.

> [!NOTE]
> **Supported Environment**: This version is optimized for **Windows + Google Antigravity**. (Support for macOS/Linux and other agents such as Claude Code is planned for future releases.)

## Requirements

- **OS**: Windows (PowerShell 5.1 / PowerShell 7+)
- **AI Tool**: Google Antigravity (Antigravity IDE / Antigravity 2.0)
- **Required Tools**:
  - Git
  - Node.js / npm *(Required for installing via `npx skills add`)*

## Features

- **Self-Contained Skill**: Bundles the core script (`wt.ps1`) inside the skill directory, making it easy to carry across projects or global environments.
- **One-Command Installation**: Easily install globally or per-project via `npx skills add asabon/agent-worktree`.
- **Safe Isolation**: Creates worktrees under `.worktrees/<branch-name>` (listed in `.gitignore`) at the repository root so everything stays safely within Antigravity's workspace scope.
- **Automatic Session Tracking**: Links AI Conversation IDs to worktrees, allowing the agent to immediately locate its environment even after switching sessions (`current` / `resume`).
- **Session Resumption (`resume`)**: Keeps the worktree intact across sessions so you can jump right back in to continue work or follow-up fixes.
- **Safe Cleanup**: Batch-removes merged worktrees using `git branch --merged` (`cleanup -Merged`), while protecting active session-linked worktrees by default unless `-Force` is passed. *(Note: `cleanup -Merged` skips worktrees whose topic branches were squash-merged because their tips are not ancestors of the base branch; use `cleanup -Branch <branch>` for squash-merged or session-linked worktrees.)*

## Directory Structure

```text
agent-worktree/                         # [Skill Development Repository]
├── .agents\                            # Repository development harness
│   └── skills\
│       ├── prepare-release\SKILL.md    # Release preparation skill
│       └── publish-release\SKILL.md    # Release publishing skill
├── .gitignore                          # Excludes "/.worktrees/"
├── AGENTS.md                           # Agent instructions for this repository
├── CHANGELOG.md                        # Version history
├── package.json                        # Version management
├── README.md                           # This document (English)
├── README.ja.md                        # Documentation (Japanese)
├── scripts\
│   └── deploy.ps1                      # Deploy script for Antigravity global skills
└── skills\
    └── agent-worktree\               # [Distributable Skill Package]
        ├── SKILL.md                    # Antigravity Skill definition (metadata.version)
        └── scripts\
            └── wt.ps1                  # Core script (session tracking & worktree ops)
```

---

## Installation

You can install this skill using the [skills CLI](https://skills.sh) (`npx`).

```powershell
# Install to Antigravity's global environment (available across all projects)
npx skills add asabon/agent-worktree -a antigravity -g

# Interactive mode to choose target agents and install scope (global / project-local)
npx skills add asabon/agent-worktree
```

---

## Workflow & Usage

### Workflow Overview

1. **Check Environment**: At session start, run `current -SessionId <id>` to check for an existing worktree.
2. **Choose Workspace**: If none exists and file changes are needed, ask the user whether to isolate in a worktree or work on a topic branch in the main tree.
3. **Work & Commit**: Implement, test, and commit inside the worktree (the worktree is preserved across sessions).
4. **Cleanup**: After the branch is merged, run `cleanup -Branch <branch>` (recommended for session-linked or squash-merged branches) or `cleanup -Merged`. *(Note: `cleanup -Merged` checks the local base ref and may skip a worktree if the merge exists only on the remote; update your local base ref or pass an up-to-date ref such as `-Base origin/main` first.)*

### Script Commands

Specify `$WT` according to how the skill was installed (when used by an AI agent, `SKILL.md` resolves this automatically via fallback):

Installed via `npx skills add -a antigravity -g`:

```powershell
$WT = "$HOME\.gemini\antigravity\skills\agent-worktree\scripts\wt.ps1"
```

Deployed locally via `scripts/deploy.ps1` (for contributors):

```powershell
$WT = "$HOME\.gemini\config\skills\agent-worktree\scripts\wt.ps1"
```

```powershell
# 1. Check the worktree linked to the current session
powershell -File $WT current -SessionId "<conversation-id>"

# 2. Create a new isolated worktree (linked to session ID)
powershell -File $WT create -Branch "feat/my-new-feature" -SessionId "<conversation-id>"

# 3. List active worktrees
powershell -File $WT list

# 4. Resume work (e.g., in a new session or for follow-up fixes)
powershell -File $WT resume -SessionId "<conversation-id>"
# or by branch name
powershell -File $WT resume -Branch "feat/my-new-feature"

# 5. Cleanup
powershell -File $WT cleanup -Merged
# or remove a specific branch worktree
powershell -File $WT cleanup -Branch "feat/my-new-feature"
```

## Development & Release (For Contributors)

### Local Deployment During Development (`deploy.ps1`)

If you clone this repository to modify or test the skill itself, you can deploy directly to your local Antigravity environment (`~/.gemini/config/skills/agent-worktree`) using `scripts/deploy.ps1`.

> [!NOTE]
> If you also installed via `npx skills add -g`, remove the unused directory (e.g., `~/.gemini/config/skills/agent-worktree`) to avoid referencing an outdated script. Because `SKILL.md` prioritizes the repository-local version when resolving `wt.ps1`, working inside this repository will always execute the local `wt.ps1`.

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

- **`prepare-release` skill**:
  - Instructing "prepare release" analyzes commits since the last tag, bumps versions (`package.json`, `SKILL.md`, `CHANGELOG.md`), creates a GitHub Draft Release, and opens a release PR.
- **`publish-release` skill**:
  - Instructing "publish release" after the PR is merged pushes the release tag, publishes the GitHub Release, and deploys the latest version to the Antigravity global environment via `deploy.ps1`.

## Roadmap
- Add a Bash script (`scripts/wt.sh`) for macOS / Linux
- Preset configurations for other agents such as Claude Code and Cursor
