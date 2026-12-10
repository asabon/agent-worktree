---
test: powershell -NoProfile -Command "$e=$null; [void][System.Management.Automation.Language.Parser]::ParseFile('skills/agent-worktree/scripts/wt.ps1',[ref]$null,[ref]$e); if($e){$e; exit 1}"
lint: powershell -NoProfile -Command "Write-Host 'No linter configured (PSScriptAnalyzer not installed)'"
typecheck: powershell -NoProfile -Command "Write-Host 'No typecheck configured'"
code:
  - skills/**
  - scripts/**
  - "*.md"
wt_cmd: powershell -ExecutionPolicy Bypass -File skills/agent-worktree/scripts/wt.ps1
issue_create: gh issue create
issue_view: gh issue view
pr_create: gh pr create
pr_view: gh pr view
base_branch: main
coderabbit_review: true
---

# Project Notes

- PowerShell ベースの `agent-worktree` スキルリポジトリ（`scripts/deploy.ps1`, `skills/agent-worktree/scripts/wt.ps1`）。
- `AGENTS.md` に従い `main` への直接編集・プッシュは禁止。実装変更は `wt.ps1` の worktree と PR 経由で行う。
- `.github/workflows/ai-review-status.yml` により CodeRabbit の `ai: *` PR ラベル自動化が有効。
