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
pr_view: gh pr view
base_branch: main
---
