'use strict';

const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const { execFileSync, spawnSync } = require('node:child_process');

const HOOK = path.join(__dirname, '..', 'bin', 'branch-deny-checkout-in-main-clone.cjs');
const SANDBOX = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'main-clone-')));
const SYSTEM_TMP = path.join(SANDBOX, 'systmp');
const MAIN_CLONE = path.join(SANDBOX, 'Git', 'qol-monorepo');
const WORKTREE = path.join(SANDBOX, 'Git', 'worktrees', 'feat-x', 'qol-monorepo');
const OTHER_REPO = path.join(SANDBOX, 'Git', 'other');

function git(dir, ...args) {
    execFileSync('git', ['-C', dir, '-c', 'user.email=t@t', '-c', 'user.name=t', '-c', 'commit.gpgsign=false', ...args], { stdio: 'ignore' });
}

for (const repo of [MAIN_CLONE, OTHER_REPO]) {
    fs.mkdirSync(repo, { recursive: true });
    git(repo, 'init', '-q', '-b', 'main');
    git(repo, 'commit', '-q', '--allow-empty', '-m', 'one');
    git(repo, 'branch', 'feature');
}
git(MAIN_CLONE, 'worktree', 'add', '-q', '--detach', WORKTREE);
test.after(() => fs.rmSync(SANDBOX, { recursive: true, force: true }));

function run(command, cwd, extra = {}) {
    const r = spawnSync('node', [HOOK], {
        input: JSON.stringify({ tool_name: 'Bash', tool_input: { command }, cwd, ...extra }),
        encoding: 'utf8',
        env: { ...process.env, TMPDIR: SYSTEM_TMP, TEMP: SYSTEM_TMP, TMP: SYSTEM_TMP },
    });
    assert.strictEqual(r.status, 0, r.stderr);
    return r.stdout ? JSON.parse(r.stdout).hookSpecificOutput : null;
}

for (const command of [
    'git checkout -b feat-x',
    'git switch -c feat-x',
    'git checkout feature',
    'git checkout -q feature',
    'git switch -',
]) {
    test(`blocks \`${command}\` in a qol-* main clone`, () => {
        const denial = run(command, MAIN_CLONE);
        assert.strictEqual(denial.permissionDecision, 'deny');
        assert.match(denial.permissionDecisionReason, /branch switch BLOCKED/);
        assert.ok(denial.permissionDecisionReason.includes(MAIN_CLONE));
        assert.match(denial.permissionDecisionReason, /git worktree add \.\.\/worktrees\//);
    });
}

for (const command of [
    'git checkout main',
    'git checkout -- Cargo.lock',
    'git checkout HEAD',
    'git status',
    'git commit -m "say git checkout feature"',
    'git checkout -b emergency # intentional',
]) {
    test(`allows \`${command}\` in a qol-* main clone`, () => {
        assert.strictEqual(run(command, MAIN_CLONE), null);
    });
}

test('follows cd and git -C into the main clone from elsewhere', () => {
    assert.strictEqual(run(`cd '${MAIN_CLONE}' && git checkout -b feat-x`, SANDBOX)?.permissionDecision, 'deny');
    assert.strictEqual(run(`git -C '${MAIN_CLONE}' checkout -b feat-x`, SANDBOX)?.permissionDecision, 'deny');
});

test('reads the folder the tool call names before the session folder', () => {
    const command = 'git checkout -b feat-x';
    assert.strictEqual(run(command, SANDBOX, { tool_input: { command, cwd: MAIN_CLONE } })?.permissionDecision, 'deny');
});

test('allows branch work in a worktree', () => {
    assert.strictEqual(run('git checkout -b feat-x', WORKTREE), null);
    assert.strictEqual(run(`cd '${WORKTREE}' && git checkout -b feat-x`, MAIN_CLONE), null);
});

test('ignores a repository that is not qol-*, and other tools', () => {
    assert.strictEqual(run('git checkout -b feat-x', OTHER_REPO), null);
    assert.strictEqual(run('git checkout -b feat-x', MAIN_CLONE, { tool_name: 'Read' }), null);
});
