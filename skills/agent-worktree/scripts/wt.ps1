<#
.SYNOPSIS
    Workspace isolation helper script using git worktree (agent-worktree).

.DESCRIPTION
    Creates, lists, resumes, and cleans up isolated git worktree
    environments per session for AI agents and developers.
    Supports automatic linking with AI session IDs (Conversation IDs) such as Antigravity.

.EXAMPLE
    powershell -File "$HOME\.gemini\config\skills\agent-worktree\scripts\wt.ps1" create -Branch "feat/login-flow" -SessionId "d2c398e9-..."
    powershell -File "$HOME\.gemini\config\skills\agent-worktree\scripts\wt.ps1" current -SessionId "d2c398e9-..."
    powershell -File "$HOME\.gemini\config\skills\agent-worktree\scripts\wt.ps1" list
    powershell -File "$HOME\.gemini\config\skills\agent-worktree\scripts\wt.ps1" resume -SessionId "d2c398e9-..."
    powershell -File "$HOME\.gemini\config\skills\agent-worktree\scripts\wt.ps1" cleanup -Branch "feat/login-flow"
    powershell -File "$HOME\.gemini\config\skills\agent-worktree\scripts\wt.ps1" cleanup -Merged
#>

[CmdletBinding()]
param(
    [Parameter(Position = 0, Mandatory = $true)]
    [ValidateSet("create", "list", "resume", "cleanup", "current")]
    [string]$Action,

    [Parameter(Position = 1)]
    [string]$Branch,

    [string]$SessionId,
    [string]$Base = "main",
    [switch]$Merged,
    [switch]$Force
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

function Normalize-Path([string]$p) {
    if ([string]::IsNullOrWhiteSpace($p)) { return "" }
    return [System.IO.Path]::GetFullPath($p).TrimEnd('\', '/')
}

function Get-RepoRoot {
    # Always return the main repository root even when invoked from a linked worktree (excluding bare repositories)
    $lines = @(git worktree list --porcelain 2>$null)
    $first = @()
    foreach ($l in $lines) {
        if ([string]::IsNullOrWhiteSpace($l)) { break }
        $first += $l.Trim()
    }
    if ($first.Count -gt 0 -and $first[0] -match '^worktree (.+)$' -and ($first -notcontains 'bare')) {
        return Normalize-Path $Matches[1].Trim()
    }

    $root = git rev-parse --show-toplevel 2>$null
    if (-not $root) {
        throw "Not inside a Git repository."
    }
    return Normalize-Path $root.Trim()
}

function Get-WorktreeBaseDir([string]$repoRoot) {
    return Join-Path $repoRoot ".worktrees"
}

function Ensure-GitIgnore([string]$repoRoot) {
    $wtBase = Get-WorktreeBaseDir -repoRoot $repoRoot
    if (-not (Test-Path -LiteralPath $wtBase)) {
        New-Item -ItemType Directory -Path $wtBase -Force | Out-Null
    }
    $gitignorePath = Join-Path $wtBase ".gitignore"

    if (-not (Test-Path -LiteralPath $gitignorePath)) {
        # Write UTF-8 without BOM so Git reliably matches '*' in PowerShell 5.1 and 7+
        [System.IO.File]::WriteAllText($gitignorePath, "*`n")
        Write-Host "Created '$gitignorePath' with '*'." -ForegroundColor DarkGray
        return
    }

    foreach ($probe in @(".worktrees/.sessions.json", ".worktrees/.worktree-check/")) {
        git -C $repoRoot check-ignore -q $probe
        if ($LASTEXITCODE -ne 0) {
            Write-Warning "'$gitignorePath' already exists but does not ignore managed files under '.worktrees/'. Add '*' to it or exclude '/.worktrees/'."
            break
        }
    }
}

function Invoke-SafeEnsureGitIgnore([string]$repoRoot) {
    try {
        Ensure-GitIgnore -repoRoot $repoRoot
    } catch {
        Write-Warning "Failed to update .worktrees/.gitignore: $_"
    }
}

function Sanitize-BranchName([string]$branchName) {
    return ($branchName -replace '[\\/:\*\?"<>\|]', '-')
}

function Get-WorktreePath([string]$repoRoot, [string]$branchName) {
    $wtBase = Get-WorktreeBaseDir -repoRoot $repoRoot
    $safeName = Sanitize-BranchName -branchName $branchName
    return Join-Path $wtBase $safeName
}

# --- Session Store Management ---

function Get-SessionStorePath([string]$repoRoot) {
    $wtBase = Get-WorktreeBaseDir -repoRoot $repoRoot
    return Join-Path $wtBase ".sessions.json"
}

function Get-SessionStore([string]$repoRoot) {
    $path = Get-SessionStorePath -repoRoot $repoRoot
    if (Test-Path $path) {
        try {
            $json = Get-Content $path -Raw | ConvertFrom-Json
            $dict = @{}
            foreach ($prop in $json.PSObject.Properties) {
                $dict[$prop.Name] = $prop.Value
            }
            return $dict
        } catch {
            return @{}
        }
    }
    return @{}
}

function Save-SessionStore([string]$repoRoot, [hashtable]$store) {
    $path = Get-SessionStorePath -repoRoot $repoRoot
    $wtBase = Get-WorktreeBaseDir -repoRoot $repoRoot
    if (-not (Test-Path $wtBase)) {
        New-Item -ItemType Directory -Path $wtBase -Force | Out-Null
    }
    Invoke-SafeEnsureGitIgnore -repoRoot $repoRoot
    $store | ConvertTo-Json -Depth 5 | Set-Content $path -Encoding UTF8
}

function Register-Session([string]$repoRoot, [string]$sessionId, [string]$branch, [string]$worktreePath) {
    if (-not $sessionId) { return }
    $store = Get-SessionStore -repoRoot $repoRoot
    $store[$sessionId] = [PSCustomObject]@{
        branch       = $branch
        worktreePath = Normalize-Path $worktreePath
        updatedAt    = (Get-Date).ToString("o")
    }
    Save-SessionStore -repoRoot $repoRoot -store $store
    Write-Host "Linked session '$sessionId' to branch '$branch'." -ForegroundColor DarkGray
}

function Unregister-Session([string]$repoRoot, [string]$targetBranchOrPath) {
    $store = Get-SessionStore -repoRoot $repoRoot
    if ($store.Count -eq 0) { return }

    $targetNorm = Normalize-Path $targetBranchOrPath
    $keysToRemove = @()

    foreach ($k in $store.Keys) {
        $entry = $store[$k]
        if ($entry.branch -eq $targetBranchOrPath -or (Normalize-Path $entry.worktreePath) -eq $targetNorm) {
            $keysToRemove += $k
        }
    }

    foreach ($k in $keysToRemove) {
        $store.Remove($k)
    }

    if ($keysToRemove.Count -gt 0) {
        Save-SessionStore -repoRoot $repoRoot -store $store
    }
}

function Get-AllWorktrees {
    $raw = git worktree list --porcelain
    $trees = @()
    $current = @{}

    foreach ($line in ($raw -split "`n")) {
        $line = $line.Trim()
        if ([string]::IsNullOrWhiteSpace($line)) {
            if ($current.ContainsKey("worktree")) {
                $trees += [PSCustomObject]$current
                $current = @{}
            }
            continue
        }

        if ($line -match '^worktree (.+)$') {
            $current["worktree"] = $Matches[1]
        } elseif ($line -match '^HEAD (.+)$') {
            $current["HEAD"] = $Matches[1]
        } elseif ($line -match '^branch refs/heads/(.+)$') {
            $current["branch"] = $Matches[1]
        } elseif ($line -eq 'bare') {
            $current["bare"] = $true
        } elseif ($line -eq 'detached') {
            $current["detached"] = $true
        }
    }
    if ($current.ContainsKey("worktree")) {
        $trees += [PSCustomObject]$current
    }
    return $trees
}

# --- Actions ---

function Invoke-Current {
    if (-not $SessionId) {
        throw "SessionId is required for 'current'. Example: wt.ps1 current -SessionId <id>"
    }

    $repoRoot = Get-RepoRoot
    $store = Get-SessionStore -repoRoot $repoRoot

    if ($store.ContainsKey($SessionId)) {
        $session = $store[$SessionId]
        $wtPath = $session.worktreePath

        if (Test-Path $wtPath) {
            Write-Host "Active worktree found for session '$SessionId':" -ForegroundColor Green
            Write-Host "Branch: $($session.branch)" -ForegroundColor Yellow
            Write-Host "Path:   $wtPath" -ForegroundColor Yellow
            Write-Host "`n[Next Step for Agent]:" -ForegroundColor Cyan
            Write-Host "cd `"$wtPath`""
            return
        } else {
            Write-Warning "Registered worktree path not found on disk: $wtPath"
        }
    }

    Write-Host "No active worktree linked to session '$SessionId'." -ForegroundColor Yellow
}

function Invoke-Create {
    if (-not $Branch) {
        throw "Branch name is required for 'create'. Example: wt.ps1 create -Branch feat/sample"
    }

    $repoRoot = Get-RepoRoot
    $targetPath = Get-WorktreePath -repoRoot $repoRoot -branchName $Branch

    if (Test-Path $targetPath) {
        throw "Target directory already exists: $targetPath. Use 'resume' or choose another branch name."
    }

    # Ensure base directory exists and verify .gitignore
    $wtBase = Get-WorktreeBaseDir -repoRoot $repoRoot
    if (-not (Test-Path $wtBase)) {
        New-Item -ItemType Directory -Path $wtBase -Force | Out-Null
    }
    Invoke-SafeEnsureGitIgnore -repoRoot $repoRoot

    Write-Host "Creating worktree for branch '$Branch' from base '$Base'..." -ForegroundColor Cyan

    $branchExists = (git branch --list $Branch) -or (git branch -r --list "origin/$Branch")

    if ($branchExists) {
        git worktree add $targetPath $Branch
    } else {
        git worktree add -b $Branch $targetPath $Base
    }
    if ($LASTEXITCODE -ne 0) {
        throw "Failed to create worktree for branch '$Branch' at '$targetPath'."
    }

    # Copy environment config files
    $envFiles = @(".env", ".env.local", ".env.development")
    foreach ($envFile in $envFiles) {
        $srcPath = Join-Path $repoRoot $envFile
        if (Test-Path $srcPath) {
            Copy-Item -Path $srcPath -Destination (Join-Path $targetPath $envFile)
            Write-Host "Copied $envFile to worktree." -ForegroundColor DarkGray
        }
    }

    # Record session ID
    if ($SessionId) {
        Register-Session -repoRoot $repoRoot -sessionId $SessionId -branch $Branch -worktreePath $targetPath
    }

    Write-Host "`nWorktree ready at:" -ForegroundColor Green
    Write-Host $targetPath -ForegroundColor Yellow
    Write-Host "`n[Next Step for Agent/User]:" -ForegroundColor Cyan
    Write-Host "cd `"$targetPath`""
}

function Invoke-List {
    $trees = Get-AllWorktrees
    $repoRoot = Get-RepoRoot
    $store = Get-SessionStore -repoRoot $repoRoot

    Write-Host "`nActive Git Worktrees:" -ForegroundColor Cyan
    Write-Host ("-" * 80) -ForegroundColor Gray

    foreach ($tree in $trees) {
        $treePath = Normalize-Path $tree.worktree
        $isMain = ($treePath -eq $repoRoot)
        $badge = if ($isMain) { "[MAIN]" } else { "[WORKTREE]" }
        $branchName = if ($tree.branch) { $tree.branch } else { "(detached)" }

        # Check session binding
        $linkedSessions = @()
        foreach ($sId in $store.Keys) {
            if ((Normalize-Path $store[$sId].worktreePath) -eq $treePath) {
                $linkedSessions += ($sId.Substring(0, [Math]::Min(8, $sId.Length)) + "...")
            }
        }
        $sessionStr = if ($linkedSessions.Count -gt 0) { " (Sessions: $($linkedSessions -join ', '))" } else { "" }

        Write-Host ("{0,-10} {1,-25} {2}{3}" -f $badge, $branchName, $tree.worktree, $sessionStr)
    }
    Write-Host ("-" * 80) -ForegroundColor Gray
}

function Invoke-Resume {
    $repoRoot = Get-RepoRoot

    # If Branch is omitted and SessionId is provided, resolve from session store
    if (-not $Branch -and $SessionId) {
        $store = Get-SessionStore -repoRoot $repoRoot
        if ($store.ContainsKey($SessionId)) {
            $Branch = $store[$SessionId].branch
            Write-Host "Resolved branch '$Branch' from SessionId '$SessionId'." -ForegroundColor DarkGray
        } else {
            throw "No worktree associated with session '$SessionId'. Please specify -Branch."
        }
    }

    if (-not $Branch) {
        throw "Branch name or SessionId is required for 'resume'. Example: wt.ps1 resume -Branch feat/sample"
    }

    $trees = Get-AllWorktrees
    $found = $trees | Where-Object { $_.branch -eq $Branch }

    if ($found) {
        $wtBase = [System.IO.Path]::GetFullPath((Get-WorktreeBaseDir -repoRoot $repoRoot)).TrimEnd('\', '/') + [System.IO.Path]::DirectorySeparatorChar
        $foundFull = [System.IO.Path]::GetFullPath($found.worktree)
        $isManagedWorktree = $foundFull.StartsWith($wtBase, [System.StringComparison]::OrdinalIgnoreCase)
        if ($isManagedWorktree -or $SessionId) {
            Invoke-SafeEnsureGitIgnore -repoRoot $repoRoot
        }
        if ($SessionId) {
            Register-Session -repoRoot $repoRoot -sessionId $SessionId -branch $Branch -worktreePath $found.worktree
        }
        Write-Host "Existing worktree found for branch '$Branch':" -ForegroundColor Green
        Write-Host $found.worktree -ForegroundColor Yellow
        Write-Host "`n[Next Step]:" -ForegroundColor Cyan
        Write-Host "cd `"$($found.worktree)`""
        return
    }

    Invoke-SafeEnsureGitIgnore -repoRoot $repoRoot
    $targetPath = Get-WorktreePath -repoRoot $repoRoot -branchName $Branch
    Write-Host "Worktree not active. Re-creating at $targetPath..." -ForegroundColor Cyan
    git worktree add $targetPath $Branch
    if ($LASTEXITCODE -ne 0) {
        throw "Failed to re-create worktree for branch '$Branch' at '$targetPath'."
    }

    if ($SessionId) {
        Register-Session -repoRoot $repoRoot -sessionId $SessionId -branch $Branch -worktreePath $targetPath
    }

    Write-Host "`nWorktree re-created at:" -ForegroundColor Green
    Write-Host $targetPath -ForegroundColor Yellow
}

function Invoke-Cleanup {
    $repoRoot = Get-RepoRoot
    $trees = Get-AllWorktrees

    if ($Merged) {
        Write-Host "Scanning for merged worktrees..." -ForegroundColor Cyan
        $cleanedCount = 0
        $store = Get-SessionStore -repoRoot $repoRoot
        $activeSessionPaths = @{}
        foreach ($sId in $store.Keys) {
            $p = Normalize-Path $store[$sId].worktreePath
            if ($p) { $activeSessionPaths[$p] = $true }
        }

        $mergedBranches = @(git branch --no-column --merged $Base --format="%(refname:lstrip=2)") | ForEach-Object { $_.Trim() } | Where-Object { $_ }
        if ($LASTEXITCODE -ne 0) {
            throw "Failed to list branches merged into '$Base'."
        }

        foreach ($tree in $trees) {
            $treePath = Normalize-Path $tree.worktree
            if ($treePath -eq $repoRoot -or -not $tree.branch) { continue }

            if ($mergedBranches -contains $tree.branch) {
                if (-not $Force -and $activeSessionPaths.ContainsKey($treePath)) {
                    Write-Host "Skipped active session worktree: $($tree.worktree) (branch: $($tree.branch)). Use -Branch '$($tree.branch)' or -Force to remove." -ForegroundColor DarkGray
                    continue
                }
                Write-Host "Removing merged worktree: $($tree.worktree) (branch: $($tree.branch))..." -ForegroundColor Yellow
                git worktree remove $tree.worktree $(if ($Force) { "--force" } else { $null })
                if ($LASTEXITCODE -ne 0) {
                    Write-Host "Skipped $($tree.worktree): git could not remove it (uncommitted changes or other error)." -ForegroundColor Yellow
                    continue
                }
                Unregister-Session -repoRoot $repoRoot -targetBranchOrPath $tree.worktree
                git branch -d $tree.branch 2>$null
                if ($LASTEXITCODE -ne 0) {
                    Write-Warning "Local branch '$($tree.branch)' was not deleted (e.g. not merged into current HEAD). Use 'git branch -D $($tree.branch)' if intended."
                }
                $cleanedCount++
            }
        }
        Write-Host "`nCleaned up $cleanedCount merged worktree(s)." -ForegroundColor Green
        return
    }

    if (-not $Branch) {
        throw "Specify -Branch <branch-name> or -Merged to perform cleanup."
    }

    $target = $trees | Where-Object { $_.branch -eq $Branch }
    if (-not $target) {
        $targetPath = Get-WorktreePath -repoRoot $repoRoot -branchName $Branch
        if (Test-Path $targetPath) {
            Write-Host "Attempting to remove dangling worktree path: $targetPath" -ForegroundColor Yellow
            git worktree remove $targetPath $(if ($Force) { "--force" } else { $null })
            if ($LASTEXITCODE -ne 0) {
                $normTarget = Normalize-Path $targetPath
                $isRegistered = ($trees | Where-Object { (Normalize-Path $_.worktree) -eq $normTarget }) -ne $null
                if ($isRegistered) {
                    throw "Failed to remove worktree '$targetPath'. Commit or discard changes, or pass -Force."
                }
                Unregister-Session -repoRoot $repoRoot -targetBranchOrPath $targetPath
                Write-Warning "Directory '$targetPath' is not registered as a git worktree and was not removed; cleared any stale session association. Remove the directory manually if no longer needed."
                return
            }
            Unregister-Session -repoRoot $repoRoot -targetBranchOrPath $targetPath
            return
        }
        throw "No active worktree found for branch '$Branch'."
    }

    if ((Normalize-Path $target.worktree) -eq $repoRoot) {
        throw "Cannot remove the main repository root worktree."
    }

    Write-Host "Removing worktree at: $($target.worktree)..." -ForegroundColor Yellow
    git worktree remove $target.worktree $(if ($Force) { "--force" } else { $null })
    if ($LASTEXITCODE -ne 0) {
        throw "Failed to remove worktree '$($target.worktree)'. Commit or discard changes, or pass -Force."
    }
    Unregister-Session -repoRoot $repoRoot -targetBranchOrPath $target.worktree

    try {
        git branch -d $Branch 2>$null
        Write-Host "Deleted local branch '$Branch'." -ForegroundColor DarkGray
    } catch {
        Write-Warning "Local branch '$Branch' was not deleted (might not be merged yet). Use 'git branch -D $Branch' if intended."
    }

    Write-Host "`nCleanup completed for '$Branch'." -ForegroundColor Green
}

# --- Main Dispatch ---
switch ($Action) {
    "create"  { Invoke-Create }
    "current" { Invoke-Current }
    "list"    { Invoke-List }
    "resume"  { Invoke-Resume }
    "cleanup" { Invoke-Cleanup }
}

