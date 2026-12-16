#!/usr/bin/env node
/**
 * Workspace isolation helper CLI using git worktree (agent-worktree).
 *
 * Creates, lists, resumes, and cleans up isolated git worktree environments
 * per session for AI agents and developers across Windows, macOS, and Linux.
 * Supports both POSIX flags (--branch, --session-id, --base, --merged, --force)
 * and legacy PowerShell-style flags (-Branch, -SessionId, -Base, -Merged, -Force).
 */

import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const VALID_ACTIONS = new Set(["create", "list", "resume", "cleanup", "current"]);
const ENV_FILES = [".env", ".env.local", ".env.development"];

function normalizePath(p, { preserveWhitespace = false } = {}) {
  if (p === undefined || p === null) return "";
  const raw = preserveWhitespace ? String(p) : String(p).trim();
  if (!raw || !raw.trim()) return "";
  const resolved = path.resolve(raw);
  const root = path.parse(resolved).root;
  if (resolved === root) return resolved;
  return resolved.replace(/[\\/]+$/, "");
}

function canonicalPath(p) {
  const norm = normalizePath(p);
  if (!norm) return "";
  try {
    return normalizePath(fs.realpathSync.native(norm));
  } catch {
    return norm;
  }
}

function pathsEqual(a, b) {
  const ca = canonicalPath(a);
  const cb = canonicalPath(b);
  if (!ca || !cb) return ca === cb;
  if (process.platform === "win32") {
    return ca.toLowerCase() === cb.toLowerCase();
  }
  return ca === cb;
}

function isPathInside(childPath, parentPath) {
  const child = canonicalPath(childPath);
  const parent = canonicalPath(parentPath);
  if (!child || !parent) return false;
  const cmpChild = process.platform === "win32" ? child.toLowerCase() : child;
  const cmpParent = process.platform === "win32" ? parent.toLowerCase() : parent;
  const rel = path.relative(cmpParent, cmpChild);
  return rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel);
}

function runGit(args, { cwd = process.cwd(), allowFailure = false, inheritStdio = false } = {}) {
  try {
    const stdout = execFileSync("git", args, {
      cwd,
      encoding: "utf8",
      stdio: inheritStdio ? "inherit" : ["ignore", "pipe", "pipe"],
    });
    return { ok: true, status: 0, stdout: stdout ?? "", stderr: "" };
  } catch (err) {
    if (allowFailure) {
      return {
        ok: false,
        status: typeof err.status === "number" ? err.status : 1,
        stdout: err.stdout ? String(err.stdout) : "",
        stderr: err.stderr ? String(err.stderr) : "",
      };
    }
    const msg = err.stderr ? String(err.stderr).trim() : err.message;
    throw new Error(msg || `git ${args.join(" ")} failed`);
  }
}

function getRepoRoot() {
  const res = runGit(["worktree", "list", "--porcelain", "-z"], { allowFailure: true });
  if (res.ok && res.stdout) {
    const firstBlock = [];
    for (const token of res.stdout.split("\0")) {
      if (token === "") break;
      firstBlock.push(token);
    }
    if (
      firstBlock.length > 0 &&
      firstBlock[0].startsWith("worktree ") &&
      !firstBlock.includes("bare")
    ) {
      return normalizePath(firstBlock[0].slice("worktree ".length), { preserveWhitespace: true });
    }
  }

  const top = runGit(["rev-parse", "--show-toplevel"], { allowFailure: true });
  if (!top.ok || !top.stdout.trim()) {
    throw new Error("Not inside a Git repository.");
  }
  return normalizePath(top.stdout.trim());
}

function getWorktreeBaseDir(repoRoot) {
  return path.join(repoRoot, ".worktrees");
}

function sanitizeBranchName(branchName) {
  return branchName.replace(/[\\/:*?"<>|]/g, "-");
}

function getWorktreePath(repoRoot, branchName) {
  return path.join(getWorktreeBaseDir(repoRoot), sanitizeBranchName(branchName));
}

function ensureGitIgnore(repoRoot) {
  const wtBase = getWorktreeBaseDir(repoRoot);
  fs.mkdirSync(wtBase, { recursive: true });
  const gitignorePath = path.join(wtBase, ".gitignore");

  if (!fs.existsSync(gitignorePath)) {
    fs.writeFileSync(gitignorePath, "*\n", { encoding: "utf8" });
    console.log(`Created '${gitignorePath}' with '*'.`);
    return;
  }

  for (const probe of [".worktrees/.sessions.json", ".worktrees/.worktree-check/"]) {
    const check = runGit(["-C", repoRoot, "check-ignore", "-q", probe], { allowFailure: true });
    if (!check.ok) {
      console.warn(
        `Warning: '${gitignorePath}' already exists but does not ignore managed files under '.worktrees/'. Add '*' to it or exclude '/.worktrees/'.`
      );
      break;
    }
  }
}

function safeEnsureGitIgnore(repoRoot) {
  try {
    ensureGitIgnore(repoRoot);
  } catch (err) {
    console.warn(`Warning: Failed to update .worktrees/.gitignore: ${err.message}`);
  }
}

function getSessionStorePath(repoRoot) {
  return path.join(getWorktreeBaseDir(repoRoot), ".sessions.json");
}

function getSessionLockPath(repoRoot) {
  return path.join(getWorktreeBaseDir(repoRoot), ".sessions.lock");
}

function sleepSync(ms) {
  const sab = new SharedArrayBuffer(4);
  const view = new Int32Array(sab);
  Atomics.wait(view, 0, 0, ms);
}

function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return Boolean(err && err.code === "EPERM");
  }
}

function readLockInfo(lockPath) {
  try {
    const raw = fs.readFileSync(lockPath, "utf8");
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object") {
      return { pid: parsed.pid, token: parsed.token };
    }
  } catch {
    // ignore malformed or concurrently removed lock
  }
  return null;
}

function isStaleLock(lockPath, staleMs) {
  const stat = fs.statSync(lockPath);
  const lockInfo = readLockInfo(lockPath);
  if (lockInfo && Number.isInteger(lockInfo.pid)) {
    return !isPidAlive(lockInfo.pid) ? { stale: true, token: lockInfo.token } : { stale: false };
  }
  if (Date.now() - stat.mtimeMs > staleMs) {
    return { stale: true, token: null };
  }
  return { stale: false };
}

function atomicCreateLockFile(destPath, payload) {
  const tmpPath = `${destPath}.${process.pid}.${payload.token}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(payload), "utf8");
  try {
    fs.linkSync(tmpPath, destPath);
  } finally {
    try {
      fs.unlinkSync(tmpPath);
    } catch {
      // ignore
    }
  }
}

function releaseOwnedLock(lockPath, ownerToken) {
  try {
    const current = readLockInfo(lockPath);
    if (current && current.token === ownerToken) {
      fs.unlinkSync(lockPath);
    }
  } catch {
    // ignore
  }
}

function tryReclaimStaleLock(lockPath, staleMs, depth = 0) {
  const check = isStaleLock(lockPath, staleMs);
  if (!check.stale) return false;

  const guardSuffix = check.token ? String(check.token).replace(/[^a-zA-Z0-9._-]/g, "_") : "corrupt";
  const reclaimPath = `${lockPath}.reclaim.${guardSuffix}`;
  const reclaimToken = randomUUID();

  try {
    atomicCreateLockFile(reclaimPath, { pid: process.pid, token: reclaimToken });
  } catch (err) {
    if (err && err.code === "EEXIST") {
      if (depth < 1) {
        try {
          return tryReclaimStaleLock(reclaimPath, staleMs, depth + 1);
        } catch (innerErr) {
          if (innerErr && innerErr.code === "ENOENT") {
            return true;
          }
          throw innerErr;
        }
      }
      return false;
    }
    throw err;
  }

  try {
    const verify = isStaleLock(lockPath, staleMs);
    if (!verify.stale || verify.token !== check.token) return false;
    fs.unlinkSync(lockPath);
    return true;
  } catch (err) {
    if (err && err.code === "ENOENT") {
      return true;
    }
    throw err;
  } finally {
    releaseOwnedLock(reclaimPath, reclaimToken);
  }
}

export function withSessionLock(repoRoot, fn, { timeoutMs = 10000, staleMs = 30000 } = {}) {
  const wtBase = getWorktreeBaseDir(repoRoot);
  fs.mkdirSync(wtBase, { recursive: true });
  const lockPath = getSessionLockPath(repoRoot);
  const ownerToken = randomUUID();
  const deadline = Date.now() + timeoutMs;

  while (true) {
    try {
      atomicCreateLockFile(lockPath, { pid: process.pid, token: ownerToken });
      break;
    } catch (err) {
      if (err && err.code === "EEXIST") {
        let shouldRetry = false;
        try {
          const check = isStaleLock(lockPath, staleMs);
          if (check.stale) {
            shouldRetry = tryReclaimStaleLock(lockPath, staleMs);
          }
        } catch (innerErr) {
          if (innerErr && innerErr.code === "ENOENT") {
            shouldRetry = true;
          } else {
            throw innerErr;
          }
        }
        if (Date.now() >= deadline) {
          throw new Error(`Timed out waiting for session store lock: ${lockPath}`);
        }
        if (shouldRetry) continue;
        sleepSync(20);
        continue;
      }
      throw err;
    }
  }

  try {
    return fn();
  } finally {
    releaseOwnedLock(lockPath, ownerToken);
  }
}

function getSessionStore(repoRoot) {
  const storePath = getSessionStorePath(repoRoot);
  if (!fs.existsSync(storePath)) return Object.create(null);
  try {
    const raw = fs.readFileSync(storePath, "utf8").replace(/^\uFEFF/, "");
    if (!raw.trim()) return Object.create(null);
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return Object.create(null);
    }
    const store = Object.create(null);
    for (const [key, value] of Object.entries(parsed)) {
      store[key] = value;
    }
    return store;
  } catch {
    return Object.create(null);
  }
}

function saveSessionStore(repoRoot, store) {
  const wtBase = getWorktreeBaseDir(repoRoot);
  fs.mkdirSync(wtBase, { recursive: true });
  safeEnsureGitIgnore(repoRoot);
  const storePath = getSessionStorePath(repoRoot);
  const tmpPath = `${storePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, `${JSON.stringify(store, null, 2)}\n`, { encoding: "utf8" });
  fs.renameSync(tmpPath, storePath);
}

function registerSession(repoRoot, sessionId, branch, worktreePath, { verifyWorktree = false } = {}) {
  if (!sessionId) return;
  withSessionLock(repoRoot, () => {
    if (verifyWorktree) {
      const stillExists = fs.existsSync(worktreePath);
      const stillOwned =
        stillExists &&
        getAllWorktrees(repoRoot).some(
          (t) => t.branch === branch && pathsEqual(t.worktree, worktreePath)
        );
      if (!stillOwned) {
        throw new Error(
          `Worktree '${worktreePath}' for branch '${branch}' is no longer active. Re-run resume to recreate it.`
        );
      }
    }
    const store = getSessionStore(repoRoot);
    store[sessionId] = {
      branch,
      worktreePath: normalizePath(worktreePath),
      updatedAt: new Date().toISOString(),
    };
    saveSessionStore(repoRoot, store);
  });
  console.log(`Linked session '${sessionId}' to branch '${branch}'.`);
}

function unregisterSessionUnlocked(repoRoot, targetBranchOrPath) {
  const store = getSessionStore(repoRoot);
  const keys = Object.keys(store);
  if (keys.length === 0) return;

  let removed = false;
  for (const k of keys) {
    const entry = store[k];
    if (
      entry &&
      (entry.branch === targetBranchOrPath || pathsEqual(entry.worktreePath, targetBranchOrPath))
    ) {
      delete store[k];
      removed = true;
    }
  }

  if (removed) {
    saveSessionStore(repoRoot, store);
  }
}

function unregisterSession(repoRoot, targetBranchOrPath) {
  withSessionLock(repoRoot, () => {
    unregisterSessionUnlocked(repoRoot, targetBranchOrPath);
  });
}

function getAllWorktrees(repoRoot) {
  const res = runGit(["-C", repoRoot, "worktree", "list", "--porcelain", "-z"]);
  const trees = [];
  let current = {};

  for (const token of res.stdout.split("\0")) {
    if (token === "") {
      if (current.worktree) {
        trees.push(current);
        current = {};
      }
      continue;
    }
    if (token.startsWith("worktree ")) {
      current.worktree = normalizePath(token.slice("worktree ".length), {
        preserveWhitespace: true,
      });
    } else if (token.startsWith("HEAD ")) {
      current.HEAD = token.slice("HEAD ".length);
    } else if (token.startsWith("branch refs/heads/")) {
      current.branch = token.slice("branch refs/heads/".length);
    } else if (token === "bare") {
      current.bare = true;
    } else if (token === "detached") {
      current.detached = true;
    }
  }
  if (current.worktree) {
    trees.push(current);
  }
  return trees;
}

function invokeCurrent(opts) {
  if (!opts.sessionId) {
    throw new Error(
      "SessionId is required for 'current'. Example: wt.mjs current --session-id <id>"
    );
  }

  const repoRoot = getRepoRoot();
  const store = getSessionStore(repoRoot);

  if (Object.prototype.hasOwnProperty.call(store, opts.sessionId)) {
    const session = store[opts.sessionId];
    const wtPath = session.worktreePath;

    if (wtPath && fs.existsSync(wtPath)) {
      console.log(`Active worktree found for session '${opts.sessionId}':`);
      console.log(`Branch: ${session.branch}`);
      console.log(`Path:   ${wtPath}`);
      console.log("\n[Next Step for Agent]:");
      console.log(`cd "${wtPath}"`);
      return;
    }
    console.warn(`Warning: Registered worktree path not found on disk: ${wtPath}`);
  }

  console.log(`No active worktree linked to session '${opts.sessionId}'.`);
}

function invokeCreate(opts) {
  if (!opts.branch) {
    throw new Error("Branch name is required for 'create'. Example: wt.mjs create --branch feat/sample");
  }

  const repoRoot = getRepoRoot();
  const targetPath = getWorktreePath(repoRoot, opts.branch);

  if (fs.existsSync(targetPath)) {
    throw new Error(
      `Target directory already exists: ${targetPath}. Use 'resume' or choose another branch name.`
    );
  }

  const wtBase = getWorktreeBaseDir(repoRoot);
  fs.mkdirSync(wtBase, { recursive: true });
  safeEnsureGitIgnore(repoRoot);

  console.log(`Creating worktree for branch '${opts.branch}' from base '${opts.base}'...`);

  const localBranch = runGit(["-C", repoRoot, "branch", "--list", opts.branch], {
    allowFailure: true,
  });
  const remoteBranch = runGit(["-C", repoRoot, "branch", "-r", "--list", `origin/${opts.branch}`], {
    allowFailure: true,
  });
  const branchExists = Boolean(localBranch.stdout.trim() || remoteBranch.stdout.trim());

  const addArgs = branchExists
    ? ["-C", repoRoot, "worktree", "add", targetPath, opts.branch]
    : ["-C", repoRoot, "worktree", "add", "-b", opts.branch, targetPath, opts.base];

  const addRes = runGit(addArgs, { allowFailure: true, inheritStdio: true });
  if (!addRes.ok) {
    throw new Error(`Failed to create worktree for branch '${opts.branch}' at '${targetPath}'.`);
  }

  for (const envFile of ENV_FILES) {
    const srcPath = path.join(repoRoot, envFile);
    if (fs.existsSync(srcPath) && fs.statSync(srcPath).isFile()) {
      fs.copyFileSync(srcPath, path.join(targetPath, envFile));
      console.log(`Copied ${envFile} to worktree.`);
    }
  }

  if (opts.sessionId) {
    registerSession(repoRoot, opts.sessionId, opts.branch, targetPath);
  }

  console.log("\nWorktree ready at:");
  console.log(targetPath);
  console.log("\n[Next Step for Agent/User]:");
  console.log(`cd "${targetPath}"`);
}

function invokeList() {
  const repoRoot = getRepoRoot();
  const trees = getAllWorktrees(repoRoot);
  const store = getSessionStore(repoRoot);

  console.log("\nActive Git Worktrees:");
  console.log("-".repeat(80));

  for (const tree of trees) {
    const isMain = pathsEqual(tree.worktree, repoRoot);
    const badge = isMain ? "[MAIN]" : "[WORKTREE]";
    const branchName = tree.branch || "(detached)";

    const linkedSessions = [];
    for (const sId of Object.keys(store)) {
      if (pathsEqual(store[sId]?.worktreePath, tree.worktree)) {
        linkedSessions.push(`${sId.slice(0, 8)}...`);
      }
    }
    const sessionStr =
      linkedSessions.length > 0 ? ` (Sessions: ${linkedSessions.join(", ")})` : "";

    console.log(`${badge.padEnd(10)} ${branchName.padEnd(25)} ${tree.worktree}${sessionStr}`);
  }
  console.log("-".repeat(80));
}

function invokeResume(opts) {
  const repoRoot = getRepoRoot();
  let branch = opts.branch;

  if (!branch && opts.sessionId) {
    const store = getSessionStore(repoRoot);
    if (Object.prototype.hasOwnProperty.call(store, opts.sessionId)) {
      branch = store[opts.sessionId].branch;
      console.log(`Resolved branch '${branch}' from SessionId '${opts.sessionId}'.`);
    } else {
      throw new Error(
        `No worktree associated with session '${opts.sessionId}'. Please specify --branch.`
      );
    }
  }

  if (!branch) {
    throw new Error(
      "Branch name or SessionId is required for 'resume'. Example: wt.mjs resume --branch feat/sample"
    );
  }

  const trees = getAllWorktrees(repoRoot);
  const found = trees.find((t) => t.branch === branch);

  if (found) {
    const wtBase = getWorktreeBaseDir(repoRoot);
    if (isPathInside(found.worktree, wtBase) || opts.sessionId) {
      safeEnsureGitIgnore(repoRoot);
    }
    if (opts.sessionId) {
      registerSession(repoRoot, opts.sessionId, branch, found.worktree, { verifyWorktree: true });
    }
    console.log(`Existing worktree found for branch '${branch}':`);
    console.log(found.worktree);
    console.log("\n[Next Step]:");
    console.log(`cd "${found.worktree}"`);
    return;
  }

  safeEnsureGitIgnore(repoRoot);
  const targetPath = getWorktreePath(repoRoot, branch);
  console.log(`Worktree not active. Re-creating at ${targetPath}...`);
  const addRes = runGit(["-C", repoRoot, "worktree", "add", targetPath, branch], {
    allowFailure: true,
    inheritStdio: true,
  });
  if (!addRes.ok) {
    throw new Error(`Failed to re-create worktree for branch '${branch}' at '${targetPath}'.`);
  }

  if (opts.sessionId) {
    registerSession(repoRoot, opts.sessionId, branch, targetPath);
  }

  console.log("\nWorktree re-created at:");
  console.log(targetPath);
}

function invokeCleanup(opts) {
  const repoRoot = getRepoRoot();
  const trees = getAllWorktrees(repoRoot);

  if (opts.merged) {
    console.log("Scanning for merged worktrees...");
    let cleanedCount = 0;

    const mergedRes = runGit(
      ["-C", repoRoot, "branch", "--no-column", "--merged", opts.base, "--format=%(refname:lstrip=2)"],
      { allowFailure: true }
    );
    if (!mergedRes.ok) {
      throw new Error(`Failed to list branches merged into '${opts.base}'.`);
    }

    const mergedBranches = new Set(
      mergedRes.stdout
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean)
    );

    for (const tree of trees) {
      if (pathsEqual(tree.worktree, repoRoot) || !tree.branch) continue;
      if (!mergedBranches.has(tree.branch)) continue;

      const removed = withSessionLock(repoRoot, () => {
        const store = getSessionStore(repoRoot);
        const isSessionActive = Object.values(store).some(
          (s) => s?.worktreePath && pathsEqual(s.worktreePath, tree.worktree)
        );
        if (!opts.force && isSessionActive) {
          console.log(
            `Skipped active session worktree: ${tree.worktree} (branch: ${tree.branch}). Use --branch '${tree.branch}' or --force to remove.`
          );
          return false;
        }

        console.log(`Removing merged worktree: ${tree.worktree} (branch: ${tree.branch})...`);
        const removeArgs = ["-C", repoRoot, "worktree", "remove", tree.worktree];
        if (opts.force) removeArgs.push("--force");
        const remRes = runGit(removeArgs, { allowFailure: true });
        if (!remRes.ok) {
          console.log(
            `Skipped ${tree.worktree}: git could not remove it (uncommitted changes or other error).`
          );
          return false;
        }

        unregisterSessionUnlocked(repoRoot, tree.worktree);
        return true;
      });

      if (!removed) continue;
      const delRes = runGit(["-C", repoRoot, "branch", "-d", tree.branch], { allowFailure: true });
      if (!delRes.ok) {
        console.warn(
          `Warning: Local branch '${tree.branch}' was not deleted (e.g. not merged into current HEAD). Use 'git branch -D ${tree.branch}' if intended.`
        );
      }
      cleanedCount++;
    }

    console.log(`\nCleaned up ${cleanedCount} merged worktree(s).`);
    return;
  }

  if (!opts.branch) {
    throw new Error("Specify --branch <branch-name> or --merged to perform cleanup.");
  }

  const target = trees.find((t) => t.branch === opts.branch);
  if (!target) {
    const targetPath = getWorktreePath(repoRoot, opts.branch);
    if (fs.existsSync(targetPath)) {
      const owner = trees.find((t) => pathsEqual(t.worktree, targetPath));
      if (owner) {
        throw new Error(
          `Target path '${targetPath}' is registered to branch '${owner.branch || "(detached)"}', not '${opts.branch}'. Refusing to remove it.`
        );
      }
      console.log(`Attempting to remove dangling worktree path: ${targetPath}`);
      const removeArgs = ["-C", repoRoot, "worktree", "remove", targetPath];
      if (opts.force) removeArgs.push("--force");
      const remRes = runGit(removeArgs, { allowFailure: true });
      if (!remRes.ok) {
        unregisterSession(repoRoot, targetPath);
        console.warn(
          `Warning: Directory '${targetPath}' is not registered as a git worktree and was not removed; cleared any stale session association. Remove the directory manually if no longer needed.`
        );
        return;
      }
      unregisterSession(repoRoot, targetPath);
      return;
    }
    throw new Error(`No active worktree found for branch '${opts.branch}'.`);
  }

  if (pathsEqual(target.worktree, repoRoot)) {
    throw new Error("Cannot remove the main repository root worktree.");
  }

  console.log(`Removing worktree at: ${target.worktree}...`);
  const removeArgs = ["-C", repoRoot, "worktree", "remove", target.worktree];
  if (opts.force) removeArgs.push("--force");
  const remRes = runGit(removeArgs, { allowFailure: true });
  if (!remRes.ok) {
    throw new Error(
      `Failed to remove worktree '${target.worktree}'. Commit or discard changes, or pass --force.`
    );
  }
  unregisterSession(repoRoot, target.worktree);

  const delRes = runGit(["-C", repoRoot, "branch", "-d", opts.branch], { allowFailure: true });
  if (delRes.ok) {
    console.log(`Deleted local branch '${opts.branch}'.`);
  } else {
    console.warn(
      `Warning: Local branch '${opts.branch}' was not deleted (might not be merged yet). Use 'git branch -D ${opts.branch}' if intended.`
    );
  }

  console.log(`\nCleanup completed for '${opts.branch}'.`);
}

function printHelp() {
  console.log(`Usage: wt.mjs <action> [options]

Actions:
  create     Create a new isolated worktree
  current    Check the active worktree for a session ID
  list       List all active worktrees and linked sessions
  resume     Resume an existing session or branch worktree
  cleanup    Remove a branch worktree or merged worktrees

Options (POSIX or PowerShell style):
  --branch, -Branch <name>          Branch name
  --session-id, -SessionId <id>     AI session / conversation ID
  --base, -Base <branch>            Base branch (default: main)
  --merged, -Merged                 Remove merged worktrees during cleanup
  --force, -Force                   Force removal during cleanup
  -h, --help                        Show this help`);
}

export function parseArgs(argv) {
  const opts = {
    action: "",
    branch: "",
    sessionId: "",
    base: "main",
    merged: false,
    force: false,
    help: false,
  };

  const positionals = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "-h" || arg === "--help") {
      opts.help = true;
      continue;
    }

    // Handle --key=value or -Key=value
    let key = arg;
    let inlineVal;
    if (arg.startsWith("-") && arg.includes("=")) {
      const eqIdx = arg.indexOf("=");
      key = arg.slice(0, eqIdx);
      inlineVal = arg.slice(eqIdx + 1);
    }

    const normKey = key.startsWith("--") ? key.slice(2).toLowerCase() : key.startsWith("-") ? key.slice(1).toLowerCase() : "";

    if (normKey) {
      const readRequiredValue = () => {
        if (inlineVal !== undefined) {
          if (!inlineVal) throw new Error(`Option ${key} requires a value.`);
          return inlineVal;
        }
        const next = argv[i + 1];
        if (next === undefined || next === "" || next.startsWith("-")) {
          throw new Error(`Option ${key} requires a value.`);
        }
        i++;
        return next;
      };
      if (normKey === "branch") {
        opts.branch = readRequiredValue();
        continue;
      }
      if (normKey === "session-id" || normKey === "sessionid") {
        opts.sessionId = readRequiredValue();
        continue;
      }
      if (normKey === "base") {
        opts.base = readRequiredValue();
        continue;
      }
      if (normKey === "merged") {
        opts.merged = true;
        continue;
      }
      if (normKey === "force") {
        opts.force = true;
        continue;
      }
      throw new Error(`Unknown option: ${arg}`);
    }

    positionals.push(arg);
  }

  if (positionals.length > 0) opts.action = positionals[0].toLowerCase();
  if (positionals.length > 1 && !opts.branch) opts.branch = positionals[1];
  return opts;
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help || !opts.action) {
    printHelp();
    if (!opts.help && !opts.action) process.exit(1);
    return;
  }
  if (!VALID_ACTIONS.has(opts.action)) {
    throw new Error(
      `Invalid action '${opts.action}'. Valid actions: ${Array.from(VALID_ACTIONS).join(", ")}`
    );
  }

  switch (opts.action) {
    case "create":
      invokeCreate(opts);
      break;
    case "current":
      invokeCurrent(opts);
      break;
    case "list":
      invokeList();
      break;
    case "resume":
      invokeResume(opts);
      break;
    case "cleanup":
      invokeCleanup(opts);
      break;
  }
}

const isDirectRun = (() => {
  if (!process.argv[1]) return false;
  try {
    return (
      fs.realpathSync.native(process.argv[1]) ===
      fs.realpathSync.native(fileURLToPath(import.meta.url))
    );
  } catch {
    return path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
  }
})();

if (isDirectRun) {
  try {
    main();
  } catch (err) {
    console.error(`Error: ${err.message}`);
    process.exit(1);
  }
}
