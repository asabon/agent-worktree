# AGENTS.md

All AI agents working in this repository must follow the rules below.

## ⚠️ Branch Protection & Core Principles (Strict)

- **Direct pushes and direct code edits on the `main` branch are prohibited.**
- **Autonomous merging into `main` by AI is prohibited.** Perform all changes on a dedicated topic branch and stop after **creating a Pull Request (PR)**.
- PR review, approval, and merging into `main` must always be performed **by the user**.

---

## Workflow Rules

1. **Check and Isolate the Workspace**:
   - Before starting or resuming any task that modifies code or files, consult the **`agent-worktree` skill** and prepare a dedicated `git worktree` environment.
   - Read-only investigations and Q&A without file changes may be performed in the main tree.
   - For new tasks, do not create an environment automatically—ask the user: "Would you like to create a dedicated worktree to isolate the workspace, or work directly in the main tree (by creating and switching to a topic branch)?" Even if the user chooses the main tree, always create and switch to a topic branch instead of editing on `main`.

2. **Work & PR Creation**:
   - Once the worktree is created, perform all implementation and testing inside that isolated directory.
   - Upon completion, create a PR (e.g., via `gh pr create` or your workflow skill) and keep the worktree intact for upcoming review feedback.

3. **Cleanup**:
   - Clean up the worktree environment only after the user instructs you to do so or after confirming that the PR has been merged.

> [!TIP]
> All exact commands and script fallback paths are defined in the **`agent-worktree` skill** (`SKILL.md`). Follow those instructions.
