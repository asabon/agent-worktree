---
test: node --test skills/agent-worktree/scripts/wt.test.mjs
lint: npm run lint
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

- PowerShell ベースの `agent-worktree` スキルリポジトリ（`scripts/deploy.ps1`, `skills/agent-worktree/scripts/wt.ps1`, `skills/agent-worktree/scripts/wt.mjs`）。
- ローカルで `npm run lint`（`oxlint`）を実行する前に `npm ci` で `devDependencies` をインストールすること（`node --test` は依存インストール不要）。
- `AGENTS.md` に従い `main` への直接編集・プッシュは禁止。実装変更は `wt.ps1` / `wt.mjs` の worktree と PR 経由で行う。
- `.github/workflows/ai-review-status.yml` により CodeRabbit の `ai: *` PR ラベル自動化が有効。
