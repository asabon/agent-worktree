---
name: prepare-release
description: Prepare a release for agent-worktree. Analyzes commits and diffs since the last release tag, bumps version in package.json and skills/agent-worktree/SKILL.md, updates CHANGELOG.md, creates a GitHub Draft Release, and opens a release PR.
---

# Release Preparation Skill (`prepare-release`)

Run this procedure when the user asks to "prepare a release" or "release vX.Y.Z".
It analyzes commit history and diffs since the previous release tag, drafts release notes, updates [`CHANGELOG.md`](../../../CHANGELOG.md) and a GitHub Draft Release, and opens a release Pull Request.

---

## 📋 Execution Steps

### 1. Pre-Release Check, Diff Analysis & Version Selection

1. **Ensure `main` is up to date**:
   ```powershell
   git switch main
   git pull origin main
   ```

2. **Analyze changes since the previous tag**:
   ```powershell
   $prevTag = git describe --tags --abbrev=0 2>$null
   if ($prevTag) {
       git log "$prevTag..HEAD" --oneline
       git diff --stat "$prevTag..HEAD"
   } else {
       git log --oneline
       git diff --stat (git rev-list --max-parents=0 HEAD)..HEAD
   }
   ```

3. **Determine the new version**:
   - Use the explicit version if specified by the user (e.g., `0.2.0`).
   - Otherwise, follow Semantic Versioning:
     - New features (`feat:`): minor bump (e.g., `0.1.0` -> `0.2.0`)
     - Bug fixes or docs/chores only (`fix:`, `chore:`, `docs:`): patch bump (e.g., `0.1.0` -> `0.1.1`)

4. **Create a release branch**:
   ```powershell
   git switch -c "chore/release-vX.Y.Z"
   ```

---

### 2. Update Files & Create Release Notes

1. **Update `package.json`**:
   - Set the `version` field to the target version (e.g., `"0.2.0"`).

2. **Update `skills/agent-worktree/SKILL.md`**:
   - Update `metadata.version` in the frontmatter to the new version.

3. **Update `CHANGELOG.md`**:
   - Add a `## [vX.Y.Z] - YYYY-MM-DD` section right below the intro.
   - Group entries cleanly under categories such as `### 🚀 Features` and `### 🐛 Bug Fixes & Improvements`.

4. **Create a GitHub Draft Release**:
   - Write the release notes to a temporary file (`scratch/release_notes.md`).
   - Remove any existing draft releases and create the new draft:
     ```powershell
     $draftIds = gh api repos/:owner/:repo/releases --jq '.[] | select(.draft == true) | .id'
     foreach ($id in $draftIds) {
         if ($id) { gh api -X DELETE "repos/:owner/:repo/releases/$id" }
     }
     gh release create "vX.Y.Z" --draft --title "vX.Y.Z" --notes-file "scratch/release_notes.md"
     Remove-Item "scratch/release_notes.md" -Force
     ```

5. **Commit & Create PR**:
   ```powershell
   git add package.json skills/agent-worktree/SKILL.md CHANGELOG.md
   git commit -m "chore: release vX.Y.Z"
   git push -u origin "chore/release-vX.Y.Z"
   gh pr create --title "chore: release vX.Y.Z" --body "Release vX.Y.Z preparation."
   ```

6. **Report to the User**:
   - Share the created PR URL and the GitHub Draft Release status with the user.
