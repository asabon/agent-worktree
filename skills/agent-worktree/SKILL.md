---
name: agent-worktree
description: Isolate AI agent sessions using git worktree, supporting automatic session tracking, resumption, and post-merge cleanup across Windows, macOS, and Linux.
metadata:
  version: "0.2.0"
---

# agent-worktree Skill

This skill defines a workflow for creating, listing, resuming, and cleaning up isolated `git worktree` environments per session (task) without polluting the main repository working tree.
When a session ID (Conversation ID) is available, linking each worktree to it lets an agent reliably locate its own workspace across session switches. When a session ID is not exposed by the host agent, manage worktrees by branch name instead.

## When to Apply
- When the user requests code or file changes (features, bug fixes, refactoring, docs, etc.)
- When resuming an existing session or branch (automatically locates the previous worktree)
- When cleaning up merged worktree environments

---

## Core Principles
1. **Check the workspace at session start**: Determine whether this is a new task or a continuation of existing work.
2. **Confirm the workspace with the user**: If no worktree is linked and a new task requires file changes, ask the user before creating one: "Would you like to create a dedicated worktree to isolate the workspace, or work directly in the main tree on a topic branch?"
3. **Never edit directly on the main branch**: When using a worktree, work inside the isolated directory (`.worktrees/...`). Even when working directly in the main tree, always create and switch to a topic branch before making edits instead of modifying `main` directly.
4. **Preserve the worktree until cleanup**: Keep the worktree directory intact across sessions or follow-up work, and report the worktree path and branch to the user.
5. **Clean up after merge**: Remove the worktree once the branch is merged into the base branch (`git branch --merged`).

---

## Resolving the Script Path

Use the bundled `wt.mjs` Node.js CLI (requires Node.js 18+, zero external dependencies; `wt.ps1` is also preserved as a backward-compatible PowerShell wrapper). Resolve `WT` across project-local and global skill installations (Antigravity, Claude Code, Codex, Copilot CLI, etc.):

**POSIX (`sh` / `bash` / `zsh` — macOS / Linux / Git Bash):**
```sh
repo_root=$(git rev-parse --show-toplevel)
main_root=$(git worktree list --porcelain | awk '/^worktree /{print substr($0,10); exit}')
for candidate in \
  "$repo_root/skills/agent-worktree/scripts/wt.mjs" \
  "$repo_root/.agents/skills/agent-worktree/scripts/wt.mjs" \
  "$repo_root/.claude/skills/agent-worktree/scripts/wt.mjs" \
  "$repo_root/.codex/skills/agent-worktree/scripts/wt.mjs" \
  "${main_root:+$main_root/skills/agent-worktree/scripts/wt.mjs}" \
  "${main_root:+$main_root/.agents/skills/agent-worktree/scripts/wt.mjs}" \
  "$HOME/.agents/skills/agent-worktree/scripts/wt.mjs" \
  "$HOME/.claude/skills/agent-worktree/scripts/wt.mjs" \
  "$HOME/.codex/skills/agent-worktree/scripts/wt.mjs" \
  "$HOME/.gemini/antigravity/skills/agent-worktree/scripts/wt.mjs" \
  "$HOME/.gemini/config/skills/agent-worktree/scripts/wt.mjs"
do
  if [ -n "$candidate" ] && [ -f "$candidate" ]; then
    WT="$candidate"
    break
  fi
done
if [ -z "$WT" ]; then
  echo "Error: agent-worktree CLI (wt.mjs) not found." >&2
  exit 1
fi
```

**PowerShell (Windows):**
```powershell
$repoRoot = (git rev-parse --show-toplevel).Trim()
$mainRoot = ((git worktree list --porcelain | Where-Object { $_ -match '^worktree ' } | Select-Object -First 1) -replace '^worktree ', '').Trim()
$WT = @(
    "$repoRoot\skills\agent-worktree\scripts\wt.mjs"
    "$repoRoot\.agents\skills\agent-worktree\scripts\wt.mjs"
    "$repoRoot\.claude\skills\agent-worktree\scripts\wt.mjs"
    "$repoRoot\.codex\skills\agent-worktree\scripts\wt.mjs"
    $(if ($mainRoot) { "$mainRoot\skills\agent-worktree\scripts\wt.mjs" })
    $(if ($mainRoot) { "$mainRoot\.agents\skills\agent-worktree\scripts\wt.mjs" })
    "$HOME\.agents\skills\agent-worktree\scripts\wt.mjs"
    "$HOME\.claude\skills\agent-worktree\scripts\wt.mjs"
    "$HOME\.codex\skills\agent-worktree\scripts\wt.mjs"
    "$HOME\.gemini\antigravity\skills\agent-worktree\scripts\wt.mjs"
    "$HOME\.gemini\config\skills\agent-worktree\scripts\wt.mjs"
) | Where-Object { $_ -and (Test-Path -LiteralPath $_) } | Select-Object -First 1
if (-not $WT) {
    throw "agent-worktree CLI (wt.mjs) not found."
}
```

---

## Lifecycle & Execution Steps

> **Note on Session IDs across agents**: If your host agent exposes a Conversation / Session ID (e.g. Antigravity), pass `--session-id "<conversation-id>"`. If your host agent does not expose a session ID (e.g. Claude Code, Codex, Copilot CLI), omit `--session-id` and identify worktrees by `--branch "<type>/<descriptive-name>"` (using `list` and `resume --branch`).

### 1. Session-Start Check & User Confirmation

At the start of a session:
- If a Conversation / Session ID is available, check whether an existing worktree is linked to it:
  ```sh
  node "$WT" current --session-id "<conversation-id>"
  ```
- Otherwise, check active worktrees and branches:
  ```sh
  node "$WT" list
  ```

- **If an existing worktree is found**:
  Move into the output path and continue working there.
- **If no worktree is found**:
  - **Read-only tasks (investigation, questions, search, etc.)**: Answer directly from the main tree.
  - **Tasks modifying code or files**: Ask the user:
    > "Would you like to create a dedicated worktree to isolate the workspace for this task, or work directly in the main tree (by creating and switching to a topic branch)?"
    > (Recommended: create a dedicated worktree for isolation)
    - Even if the user chooses to work directly in the main tree, never edit on `main` (the default branch); create and switch to a topic branch first. Note that direct main-tree work is outside `wt.mjs` session/worktree tracking, so manage it with standard Git branch commands (create topic branch, delete branch after merge) rather than `resume`.

### 2. Create an Isolated Environment (`create`)

When the user chooses worktree isolation, pick a descriptive branch name and run `create` (include `--session-id` when available):

```sh
# With session ID (when available)
node "$WT" create --branch "<type>/<descriptive-name>" --session-id "<conversation-id>"

# Without session ID (branch-based workflow)
node "$WT" create --branch "<type>/<descriptive-name>"
```
- Examples: `feat/user-auth`, `fix/login-button-style`, `refactor/api-client`
- The script creates an independent worktree under `.worktrees/<sanitized-name>` at the repository root and (when `--session-id` is passed) links it to the session ID.
- **Important**: After creation, switch your working directory to the output worktree path before making edits.

### 3. Implement Changes

Edit files, run tests, and commit normally inside the created worktree directory:

```sh
# Work and commit inside the worktree
git add .
git commit -m "feat: implement user authentication flow"
```

### 4. Resume a Session (`resume`)

To resume an existing session or a specified branch:

```sh
# Resume by session ID
node "$WT" resume --session-id "<conversation-id>"

# Resume by branch name
node "$WT" resume --branch "<type>/<descriptive-name>"
```

### 5. Clean Up After Merge (`cleanup`)

Once the branch is merged into the base branch, remove the unneeded worktree:

```sh
# Remove a specific branch worktree (recommended for session-linked or squash-merged branches)
node "$WT" cleanup --branch "<type>/<descriptive-name>"

# Batch-remove merged worktrees without active sessions (detected via local git branch --merged)
node "$WT" cleanup --merged
```
- `cleanup --merged` skips worktrees linked to active sessions by default (since a newly created worktree starts at the base branch before any commits) unless `--force` is passed, and checks the local `--base` ref (default `main`). For squash-merged or session-linked worktrees, use `cleanup --branch "<type>/<descriptive-name>"`.

### 6. List Active Worktrees (`list`)

To inspect active worktrees and linked sessions:

```sh
node "$WT" list
```
