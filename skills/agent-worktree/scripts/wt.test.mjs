import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { parseArgs, withSessionLock } from "./wt.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WT_MJS = path.join(__dirname, "wt.mjs");
const WT_PS1 = path.join(__dirname, "wt.ps1");

const GIT_OVERRIDE_VARS = new Set([
  "GIT_DIR",
  "GIT_WORK_TREE",
  "GIT_INDEX_FILE",
  "GIT_OBJECT_DIRECTORY",
  "GIT_ALTERNATE_OBJECT_DIRECTORIES",
  "GIT_COMMON_DIR",
  "GIT_PREFIX",
  "GIT_CONFIG",
  "GIT_CONFIG_PARAMETERS",
  "GIT_CONFIG_COUNT",
  "GIT_CEILING_DIRECTORIES",
  "GIT_DISCOVERY_ACROSS_FILESYSTEM",
]);

function getCleanEnv() {
  const env = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (!GIT_OVERRIDE_VARS.has(key.toUpperCase())) {
      env[key] = value;
    }
  }
  return env;
}

const CLEAN_ENV = getCleanEnv();

function git(cwd, args) {
  return execFileSync("git", args, {
    cwd,
    env: CLEAN_ENV,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
}

function runWt(cwd, args) {
  return execFileSync(process.execPath, [WT_MJS, ...args], {
    cwd,
    env: CLEAN_ENV,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
}

function createTempRepo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "agent-worktree-test-"));
  git(dir, ["init", "-b", "main"]);
  git(dir, ["config", "user.email", "test@example.com"]);
  git(dir, ["config", "user.name", "Test User"]);
  fs.writeFileSync(path.join(dir, "README.md"), "# test\n", "utf8");
  fs.writeFileSync(path.join(dir, ".gitignore"), ".env\n", "utf8");
  git(dir, ["add", "README.md", ".gitignore"]);
  git(dir, ["commit", "-m", "initial commit"]);
  return dir;
}

test("parseArgs supports POSIX and PowerShell-style flags", () => {
  const posix = parseArgs([
    "create",
    "--branch",
    "feat/posix",
    "--session-id",
    "sess-1",
    "--base",
    "develop",
    "--merged",
    "--force",
  ]);
  assert.deepEqual(posix, {
    action: "create",
    branch: "feat/posix",
    sessionId: "sess-1",
    base: "develop",
    merged: true,
    force: true,
    help: false,
  });

  const ps = parseArgs([
    "cleanup",
    "-Branch",
    "feat/ps",
    "-SessionId",
    "sess-2",
    "-Base",
    "main",
    "-Merged",
    "-Force",
  ]);
  assert.deepEqual(ps, {
    action: "cleanup",
    branch: "feat/ps",
    sessionId: "sess-2",
    base: "main",
    merged: true,
    force: true,
    help: false,
  });

  const positional = parseArgs(["resume", "feat/pos", "--session-id=sess-3"]);
  assert.equal(positional.action, "resume");
  assert.equal(positional.branch, "feat/pos");
  assert.equal(positional.sessionId, "sess-3");

  assert.throws(() => parseArgs(["create", "--unknown"]), /Unknown option/);
  assert.throws(() => parseArgs(["create", "--branch"]), /requires a value/);
  assert.throws(() => parseArgs(["create", "--branch", "feat/a", "--session-id"]), /requires a value/);
  assert.throws(() => parseArgs(["create", "--branch", "--session-id", "s1"]), /requires a value/);
  assert.throws(() => parseArgs(["create", "--base="]), /requires a value/);
});

test("lifecycle: create, current, list, resume, and cleanup (--branch)", (t) => {
  const repo = createTempRepo();
  t.after(() => fs.rmSync(repo, { recursive: true, force: true }));

  fs.writeFileSync(path.join(repo, ".env"), "SECRET=1\n", "utf8");

  const createOut = runWt(repo, [
    "create",
    "--branch",
    "feat/alpha",
    "--session-id",
    "session-12345678",
  ]);
  assert.match(createOut, /Worktree ready at:/);
  assert.match(createOut, /Copied \.env to worktree\./);

  const wtPath = path.join(repo, ".worktrees", "feat-alpha");
  assert.equal(fs.existsSync(wtPath), true);
  assert.equal(fs.existsSync(path.join(wtPath, ".env")), true);
  assert.equal(fs.readFileSync(path.join(repo, ".worktrees", ".gitignore"), "utf8"), "*\n");

  const currentOut = runWt(repo, ["current", "--session-id", "session-12345678"]);
  assert.match(currentOut, /Active worktree found/);
  assert.match(currentOut, /Branch: feat\/alpha/);

  const missingOut = runWt(repo, ["current", "--session-id", "non-existent"]);
  assert.match(missingOut, /No active worktree linked/);

  const listOut = runWt(repo, ["list"]);
  assert.match(listOut, /\[MAIN\]/);
  assert.match(listOut, /\[WORKTREE\]/);
  assert.match(listOut, /feat\/alpha/);
  assert.match(listOut, /session-\.\.\./);

  const resumeBySession = runWt(repo, ["resume", "--session-id", "session-12345678"]);
  assert.match(resumeBySession, /Existing worktree found for branch 'feat\/alpha'/);

  const resumeByBranch = runWt(repo, ["resume", "--branch", "feat/alpha"]);
  assert.match(resumeByBranch, /Existing worktree found for branch 'feat\/alpha'/);

  const cleanupOut = runWt(repo, ["cleanup", "--branch", "feat/alpha"]);
  assert.match(cleanupOut, /Cleanup completed for 'feat\/alpha'/);
  assert.equal(fs.existsSync(wtPath), false);

  const sessions = JSON.parse(
    fs.readFileSync(path.join(repo, ".worktrees", ".sessions.json"), "utf8")
  );
  assert.equal(sessions["session-12345678"], undefined);
});

test("cleanup --merged skips active sessions unless --force is passed", (t) => {
  const repo = createTempRepo();
  t.after(() => fs.rmSync(repo, { recursive: true, force: true }));

  runWt(repo, ["create", "--branch", "feat/unlinked"]);
  runWt(repo, ["create", "--branch", "feat/linked", "--session-id", "sess-active"]);

  const firstCleanup = runWt(repo, ["cleanup", "--merged"]);
  assert.match(firstCleanup, /Removing merged worktree:.*feat-unlinked/);
  assert.match(firstCleanup, /Skipped active session worktree:.*feat-linked/);
  assert.equal(fs.existsSync(path.join(repo, ".worktrees", "feat-unlinked")), false);
  assert.equal(fs.existsSync(path.join(repo, ".worktrees", "feat-linked")), true);

  const forcedCleanup = runWt(repo, ["cleanup", "--merged", "--force"]);
  assert.match(forcedCleanup, /Removing merged worktree:.*feat-linked/);
  assert.equal(fs.existsSync(path.join(repo, ".worktrees", "feat-linked")), false);
});

test(
  "wt.ps1 backward-compatible wrapper forwards arguments to wt.mjs",
  { skip: process.platform !== "win32" },
  (t) => {
    const repo = createTempRepo();
    t.after(() => fs.rmSync(repo, { recursive: true, force: true }));

    const createOut = execFileSync(
      "powershell",
      [
        "-NoProfile",
        "-ExecutionPolicy",
        "Bypass",
        "-File",
        WT_PS1,
        "create",
        "-Branch",
        "feat/ps-compat",
        "-SessionId",
        "ps-session-1",
      ],
      { cwd: repo, env: CLEAN_ENV, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }
    );
    assert.match(createOut, /Worktree ready at:/);

    const cleanupOut = execFileSync(
      "powershell",
      [
        "-NoProfile",
        "-ExecutionPolicy",
        "Bypass",
        "-File",
        WT_PS1,
        "cleanup",
        "-Branch",
        "feat/ps-compat",
      ],
      { cwd: repo, env: CLEAN_ENV, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }
    );
    assert.match(cleanupOut, /Cleanup completed for 'feat\/ps-compat'/);
  }
);

test("edge cases: __proto__ session ID, .env directory, and cleanup branch ownership", (t) => {
  const repo = createTempRepo();
  t.after(() => fs.rmSync(repo, { recursive: true, force: true }));

  // Empty .env directory should be skipped without failing session registration.
  fs.mkdirSync(path.join(repo, ".env"), { recursive: true });

  const createProto = runWt(repo, ["create", "--branch", "feat/proto", "--session-id", "__proto__"]);
  assert.match(createProto, /Linked session '__proto__'/);
  const currentProto = runWt(repo, ["current", "--session-id", "__proto__"]);
  assert.match(currentProto, /Active worktree found for session '__proto__'/);

  // cleanup --branch feat/x must NOT remove a worktree registered to feat-x at the same sanitized path.
  runWt(repo, ["create", "--branch", "feat-x", "--session-id", "sess-owner"]);
  assert.throws(
    () => runWt(repo, ["cleanup", "--branch", "feat/x"]),
    /registered to branch 'feat-x', not 'feat\/x'/
  );
  assert.equal(fs.existsSync(path.join(repo, ".worktrees", "feat-x")), true);
});

test("withSessionLock does not reclaim a live PID lock and reclaims a dead PID lock", (t) => {
  const repo = createTempRepo();
  t.after(() => fs.rmSync(repo, { recursive: true, force: true }));

  const wtBase = path.join(repo, ".worktrees");
  const lockPath = path.join(wtBase, ".sessions.lock");
  fs.mkdirSync(wtBase, { recursive: true });

  // Live PID lock older than staleMs must NOT be stolen.
  fs.writeFileSync(lockPath, JSON.stringify({ pid: process.pid, token: "live-token" }), "utf8");
  const past = new Date(Date.now() - 60000);
  fs.utimesSync(lockPath, past, past);
  assert.throws(
    () => withSessionLock(repo, () => {}, { timeoutMs: 80, staleMs: 10 }),
    /Timed out waiting for session store lock/
  );
  assert.equal(fs.existsSync(lockPath), true);

  // Dead PID lock should be reclaimed cleanly and removed on release.
  fs.writeFileSync(lockPath, JSON.stringify({ pid: 99999999, token: "dead-token" }), "utf8");
  const result = withSessionLock(repo, () => "acquired", { timeoutMs: 1000, staleMs: 30000 });
  assert.equal(result, "acquired");
  assert.equal(fs.existsSync(lockPath), false);

  // Abandoned dead-PID reclaim guard should also be recovered cleanly.
  const reclaimPath = `${lockPath}.reclaim.dead-token-2`;
  fs.writeFileSync(lockPath, JSON.stringify({ pid: 99999999, token: "dead-token-2" }), "utf8");
  fs.writeFileSync(reclaimPath, JSON.stringify({ pid: 99999998, token: "dead-reclaim" }), "utf8");
  const recovered = withSessionLock(repo, () => "recovered", { timeoutMs: 1000, staleMs: 30000 });
  assert.equal(recovered, "recovered");
  assert.equal(fs.existsSync(lockPath), false);
  assert.equal(fs.existsSync(reclaimPath), false);
});
