---
name: publish-release
description: Publish a release for agent-worktree. Tags main branch, publishes the GitHub Release, and automatically deploys the released version to Antigravity global skills directory.
---

# Release Publishing Skill (`publish-release`)

Run this procedure when the user confirms "I merged the release PR" or asks to "publish the release".
It creates and pushes the release tag, publishes the GitHub Release, and deploys the latest released version to the Antigravity global skills directory.

---

## 📋 Execution Steps

### 1. Update `main` & Clean Up Topic Branch

```powershell
git switch main
git pull origin main
git fetch --prune
# Delete the merged release branch if it still exists
git branch -D chore/release-vX.Y.Z 2>$null
```

---

### 2. Create & Push the Release Tag

1. Read the version from `package.json`:
   ```powershell
   $version = (Get-Content package.json -Raw | ConvertFrom-Json).version
   $tag = "v$version"
   ```

2. Create and push the tag:
   ```powershell
   git tag $tag
   git push origin $tag
   ```

---

### 3. Publish the GitHub Release

Convert the Draft Release into a published Release:

```powershell
# Find the Draft Release ID and set draft=false
$releaseId = gh api repos/:owner/:repo/releases --jq ".[] | select(.tag_name == '$tag') | .id"
if ($releaseId) {
    gh api -X PATCH "repos/:owner/:repo/releases/$releaseId" -f draft=false
    Write-Host "Published GitHub Release $tag successfully!" -ForegroundColor Green
} else {
    # Fallback: create directly if no draft exists
    gh release create $tag --title $tag --notes "Release $tag"
}
```

---

### 4. Deploy Latest Version to Global Skills Directory

Deploy the newly released version to the local Antigravity global skills directory:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\deploy.ps1
```

- Check deployment status:
  ```powershell
  powershell -ExecutionPolicy Bypass -File .\scripts\deploy.ps1 -Status
  ```

---

### 5. Report Completion

Report the following to the user:
- Release tag: `vX.Y.Z`
- GitHub Release URL: `https://github.com/:owner/:repo/releases/tag/vX.Y.Z`
- Confirmation that the latest version has been deployed to the global skills directory
