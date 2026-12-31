import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test, { after } from "node:test";

const SANDBOX = realpathSync.native(mkdtempSync(path.join(tmpdir(), "branch-move-")));
const SYSTEM_TMP = path.join(SANDBOX, "systmp");
for (const name of ["TMPDIR", "TEMP", "TMP"]) process.env[name] = SYSTEM_TMP;
const { findMove, worktreeCommand } = await import("../branch-move.mjs");

const CLONE = path.join(SANDBOX, "repo");
const WORKTREE = path.join(SANDBOX, "linked");
const SCRATCH = path.join(SYSTEM_TMP, "scratch");

function git(dir, ...args) {
  execFileSync("git", ["-C", dir, "-c", "user.email=t@t", "-c", "user.name=t", "-c", "commit.gpgsign=false", "-c", "tag.gpgsign=false", ...args], { stdio: "ignore" });
}

function makeRepo(dir) {
  mkdirSync(dir, { recursive: true });
  git(dir, "init", "-q", "-b", "main");
  writeFileSync(path.join(dir, "file.txt"), "x");
  git(dir, "add", ".");
  git(dir, "commit", "-q", "-m", "one");
  git(dir, "branch", "feature");
  git(dir, "tag", "v1");
  git(dir, "update-ref", "refs/remotes/origin/main", "HEAD");
  git(dir, "update-ref", "refs/remotes/origin/remote-only", "HEAD");
}

makeRepo(CLONE);
makeRepo(SCRATCH);
git(CLONE, "worktree", "add", "-q", "--detach", WORKTREE);
after(() => rmSync(SANDBOX, { recursive: true, force: true }));

const MOVES = [
  ["git checkout feature", "feature"],
  ["git checkout -q feature", "feature"],
  ["git checkout -f feature 2>&1 | tail -1", "feature"],
  ["git checkout remote-only", "remote-only"],
  ["git checkout origin/remote-only", "remote-only"],
  ["git checkout -b new", "new"],
  ["git switch -c new", "new"],
  ["git switch 'feature'", "feature"],
  ["git status && git switch feature", "feature"],
  ["(git checkout feature)", "feature"],
  ['bash -c "git checkout feature"', "feature"],
  ["bash <<'E'\ngit checkout feature\nE", "feature"],
  ["git checkout -", null],
  ["git switch -", null],
];

for (const [command, branch] of MOVES) {
  test(`a move in a main clone: ${JSON.stringify(command)}`, () => {
    const move = findMove(command, CLONE);
    assert.equal(move?.root, CLONE);
    assert.equal(move.branch, branch);
  });
}

const STAYS = [
  "git checkout main",
  "git switch -q main && git pull",
  "git checkout origin/main",
  "git checkout v1",
  "git checkout HEAD~1",
  "git checkout --detach feature",
  "git checkout file.txt",
  "git checkout .",
  "git checkout -- file.txt",
  "git checkout feature -- file.txt",
  "git worktree add ../w -b new",
  'echo "git checkout feature"',
  'git commit -m "say git checkout feature"',
  "cat <<'E' > note.md\ngit checkout feature\nE",
  "rg 'git switch feature' .",
  "ls # git checkout feature",
];

for (const command of STAYS) {
  test(`no move: ${JSON.stringify(command)}`, () => {
    assert.equal(findMove(command, CLONE), null);
  });
}

test("a linked worktree and a clone under the temp folder may move", () => {
  for (const command of ["git checkout feature", "git checkout -b new", "git switch -c new"]) {
    assert.equal(findMove(command, WORKTREE), null);
    assert.equal(findMove(command, SCRATCH), null);
  }
});

test("the folder follows cd and -C", () => {
  assert.equal(findMove(`cd '${CLONE}' && git checkout feature`, SANDBOX)?.root, CLONE);
  assert.equal(findMove(`cd '${SANDBOX}'; cd repo && git checkout feature`, WORKTREE)?.root, CLONE);
  assert.equal(findMove(`git -C '${CLONE}' switch feature`, WORKTREE)?.root, CLONE);
  assert.equal(findMove(`cd '${WORKTREE}' && git checkout -b new`, CLONE), null);
  assert.equal(findMove(`(cd '${WORKTREE}') && git checkout feature`, CLONE)?.root, CLONE);
  assert.equal(findMove('cd "$DIR" && git checkout feature', CLONE), null);
  assert.equal(findMove("git checkout feature", SANDBOX), null);
});

test("the worktree command creates a branch only when it does not exist", () => {
  assert.equal(worktreeCommand(findMove("git checkout feature", CLONE)), "git worktree add ../worktrees/feature/repo feature");
  assert.equal(worktreeCommand(findMove("git checkout -b new", CLONE)), "git worktree add ../worktrees/new/repo -b new");
  assert.equal(worktreeCommand(findMove("git switch -", CLONE)), "git worktree add ../worktrees/<branch>/repo <branch>");
});
