---
name: agent-worktree
description: Isolate AI agent sessions using git worktree, supporting automatic session tracking, PR creation, review feedback handling, and post-merge cleanup.
metadata:
  version: "0.1.0"
---

# agent-worktree Skill

This skill defines a complete workflow for creating, resuming, creating Pull Requests from, and cleaning up isolated `git worktree` environments per session (task) without polluting the main repository working tree.
By linking each worktree to an AI session ID (Conversation ID), an agent can reliably locate its own workspace even across session switches.

## When to Apply
- When the user requests code or file changes (features, bug fixes, refactoring, docs, etc.)
- When resuming an existing session (automatically locates the previous worktree)
- When addressing review feedback or making follow-up fixes on an existing PR
- When cleaning up merged worktree environments

---

## Core Principles
1. **Check the workspace at session start**: Determine whether this is a new task or a continuation of existing work.
2. **Confirm the workspace with the user**: If no worktree is linked and a new task requires file changes, ask the user before creating one: "Would you like to create a dedicated worktree to isolate the workspace, or work directly in the main tree on a topic branch?"
3. **Never edit directly on the main branch**: When using a worktree, work inside the isolated directory (`.worktrees/...`). Even when working directly in the main tree, always create and switch to a topic branch before making edits instead of modifying `main` directly.
4. **Never merge without permission**: Stop after creating the PR and wait for the user to review and merge.
5. **Preserve the worktree after PR creation**: Keep the worktree directory intact for upcoming review feedback, and report the PR URL and worktree path to the user.
6. **Clean up after merge**: Remove the worktree once review feedback is resolved and the PR is merged.

---

## Resolving the Script Path

Use the bundled `wt.ps1` script. To work reliably across global installations, project-local installations, and development inside this repository, resolve `$WT` with the following fallback order:

```powershell
$repoRoot = (git rev-parse --show-toplevel).Trim()
$mainRoot = ((git worktree list --porcelain | Where-Object { $_ -match '^worktree ' } | Select-Object -First 1) -replace '^worktree ', '').Trim()
$WT = @(
    "$repoRoot\skills\agent-worktree\scripts\wt.ps1"
    "$repoRoot\.agents\skills\agent-worktree\scripts\wt.ps1"
    $(if ($mainRoot) { "$mainRoot\.agents\skills\agent-worktree\scripts\wt.ps1" })
    "$HOME\.agents\skills\agent-worktree\scripts\wt.ps1"
    "$HOME\.gemini\antigravity\skills\agent-worktree\scripts\wt.ps1"
    "$HOME\.gemini\config\skills\agent-worktree\scripts\wt.ps1"
) | Where-Object { $_ -and (Test-Path -LiteralPath $_) } | Select-Object -First 1
```

---

## Lifecycle & Execution Steps

### 1. Session-Start Check & User Confirmation

At the start of a session, check whether an existing worktree is already linked to the current Conversation ID:

```powershell
powershell -ExecutionPolicy Bypass -File $WT current -SessionId "<conversation-id>"
```

- **If an existing worktree is found**:
  Move into the output path and continue working there.
- **If no worktree is found**:
  - **Read-only tasks (investigation, questions, search, etc.)**: Answer directly from the main tree.
  - **Tasks modifying code or files**: Ask the user:
    > "Would you like to create a dedicated worktree to isolate the workspace for this task, or work directly in the main tree (by creating and switching to a topic branch)?"
    > (Recommended: create a dedicated worktree for isolation)
    - Even if the user chooses to work directly in the main tree, never edit on `main` (the default branch); create and switch to a topic branch first. Note that direct main-tree work is outside `wt.ps1` session/worktree tracking, so manage it with standard Git branch commands (create topic branch, open PR, delete branch after merge) rather than `resume`.

### 2. Create an Isolated Environment (`create`)

When the user chooses worktree isolation, pick a descriptive branch name and run `create` with `-SessionId`:

```powershell
powershell -ExecutionPolicy Bypass -File $WT create -Branch "<type>/<descriptive-name>" -SessionId "<conversation-id>"
```
- Examples: `feat/user-auth`, `fix/login-button-style`, `refactor/api-client`
- The script creates an independent worktree under `.worktrees/<sanitized-name>` at the repository root and links it to the session ID.
- **Important**: After creation, switch your working directory to the output worktree path before making edits.

### 3. Implement Changes

Edit files, run tests, and commit normally inside the created worktree directory:

```powershell
# Work and commit inside the worktree
git add .
git commit -m "feat: implement user authentication flow"
```

### 4. Create a Pull Request (`pr`)

Once implementation and testing are complete, create a PR:

```powershell
powershell -ExecutionPolicy Bypass -File $WT pr -Title "<PR title>" -Body "<PR summary and changes>"
```
- This pushes the branch to the remote and creates a GitHub PR.
- **The worktree is preserved after PR creation** for follow-up review feedback.
- Report the PR URL and worktree path to the user, noting that the environment is kept for review feedback.

### 5. Address Review Feedback / Resume a Session (`resume`)

To resume an existing session or a specified branch:

```powershell
# Resume by session ID
powershell -ExecutionPolicy Bypass -File $WT resume -SessionId "<conversation-id>"

# Resume by branch name
powershell -ExecutionPolicy Bypass -File $WT resume -Branch "<type>/<descriptive-name>"
```

### 6. Clean Up After Merge (`cleanup`)

Once the PR is merged, remove the unneeded worktree:

```powershell
# Batch-remove all merged worktrees
powershell -ExecutionPolicy Bypass -File $WT cleanup -Merged

# Or remove a specific branch worktree
powershell -ExecutionPolicy Bypass -File $WT cleanup -Branch "<type>/<descriptive-name>"
```

### 7. List Active Worktrees (`list`)

To inspect active worktrees, linked sessions, and PR status (Open / Merged):

```powershell
powershell -ExecutionPolicy Bypass -File $WT list
```
