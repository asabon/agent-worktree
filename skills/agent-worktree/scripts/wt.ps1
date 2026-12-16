<#
.SYNOPSIS
    Backward-compatible PowerShell wrapper for wt.mjs (agent-worktree).

.DESCRIPTION
    Forwards all arguments to the cross-platform Node.js CLI (wt.mjs).
    Requires Node.js 18+ on PATH.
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

$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
if (-not $nodeCmd) {
    throw "Node.js 18+ is required to run agent-worktree (wt.mjs). Please install Node.js and ensure 'node' is on PATH."
}

$mjsPath = Join-Path $PSScriptRoot "wt.mjs"
if (-not (Test-Path -LiteralPath $mjsPath)) {
    throw "wt.mjs not found at '$mjsPath'."
}

$forwardArgs = @($Action)
if ($Branch)    { $forwardArgs += @("--branch", $Branch) }
if ($SessionId) { $forwardArgs += @("--session-id", $SessionId) }
if ($Base)      { $forwardArgs += @("--base", $Base) }
if ($Merged)    { $forwardArgs += "--merged" }
if ($Force)     { $forwardArgs += "--force" }

& $nodeCmd.Source $mjsPath @forwardArgs
exit $LASTEXITCODE
