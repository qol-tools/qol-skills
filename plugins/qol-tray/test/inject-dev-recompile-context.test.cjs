'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const HOOK = path.join(__dirname, '..', 'bin', 'inject-dev-recompile-context.cjs');
const SKILL = path.join(__dirname, '..', 'skills', 'qol-tray-dev-recompile', 'SKILL.md');
const { reminderText, silenced, FLAG } = require(HOOK);

function runHook(cwd, home) {
    const env = { ...process.env, HOME: home, USERPROFILE: home, CLAUDE_CONFIG_DIR: '' };
    return spawnSync('node', [HOOK], { input: JSON.stringify({ cwd }), encoding: 'utf8', env });
}

function tempHome() {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'recompile-hook-'));
    fs.mkdirSync(path.join(home, '.claude'));
    return home;
}

test('injects the skill block as SessionStart context in a qol-* tree', () => {
    const r = runHook('/home/u/Git/qol-monorepo', tempHome());
    assert.equal(r.status, 0);
    const payload = JSON.parse(r.stdout);
    assert.equal(payload.hookSpecificOutput.hookEventName, 'SessionStart');
    assert.equal(payload.hookSpecificOutput.additionalContext, reminderText());
    assert.match(payload.hookSpecificOutput.additionalContext, /^\[qol-tray-dev-recompile\]/);
});

test('the injected text agrees with the skill on stale binaries', () => {
    const text = reminderText();
    assert.match(text, /\/proc\/<pid>\/exe/);
    assert.doesNotMatch(text, /plugin-[a-z]/);
    assert.doesNotMatch(text, /kill_all_plugin_processes|exec_restart/);
    assert.doesNotMatch(text, /DO NOT speculate/);
});

test('stays silent outside a qol-* tree', () => {
    const r = runHook('/home/u/Git/Economy', tempHome());
    assert.equal(r.status, 0);
    assert.equal(r.stdout, '');
});

test('the reader flag silences it', () => {
    const home = tempHome();
    fs.writeFileSync(path.join(home, '.claude', FLAG), '');
    assert.equal(silenced({}, home), true);
    const r = runHook('/home/u/Git/qol-monorepo', home);
    assert.equal(r.status, 0);
    assert.equal(r.stdout, '');
});

test('a skill without the block yields no text', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'recompile-skill-'));
    const file = path.join(dir, 'SKILL.md');
    fs.writeFileSync(file, '# no block\n');
    assert.equal(reminderText(file), '');
    assert.equal(reminderText(path.join(dir, 'missing.md')), '');
    assert.ok(fs.readFileSync(SKILL, 'utf8').includes('<!-- inject:start -->'));
});
