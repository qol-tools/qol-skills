'use strict';

const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const { GUARDS } = require('../bin/bash-guards.cjs');

const ROOT = path.join(__dirname, '..');
const RUNNER = path.join(ROOT, 'bin', 'bash-guards.cjs');
const CWD = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bash-guards-')), 'qol-monorepo');
fs.mkdirSync(CWD, { recursive: true });
test.after(() => fs.rmSync(path.dirname(CWD), { recursive: true, force: true }));

function run(command) {
    const payload = { hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command }, cwd: CWD, session_id: 'bash-guards-test' };
    const result = spawnSync(process.execPath, [RUNNER], { input: JSON.stringify(payload), encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout ? JSON.parse(result.stdout).hookSpecificOutput : null;
}

test('hooks.json starts one process for a Bash call and none of the guards beside it', () => {
    const hooks = JSON.parse(fs.readFileSync(path.join(ROOT, 'hooks', 'hooks.json'), 'utf8')).hooks.PreToolUse;
    const started = hooks.filter((group) => new RegExp(`^(?:${group.matcher})$`).test('Bash')).flatMap((group) => group.hooks);
    assert.deepEqual(started.map((hook) => hook.command.split(' ').pop()), ['bin/bash-guards.cjs']);
});

test('every guard the runner names answers a payload', () => {
    for (const name of GUARDS) assert.equal(typeof require(`../bin/${name}.cjs`).answer, 'function', name);
});

test('a plain command passes in silence', () => {
    assert.equal(run('ls -la'), null);
});

test('two denials and a reminder reach the agent in one answer', () => {
    const answer = run('git branch tray-32-foo && cargo build && git commit -m "fix: x"');
    assert.equal(answer.permissionDecision, 'deny');
    assert.match(answer.permissionDecisionReason, /\[branch-deny-pid-branch-name\]/);
    assert.match(answer.permissionDecisionReason, /\[build-deny-local\]/);
    assert.match(answer.additionalContext, /REMINDER from pre-commit hook/);
});
