'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const rows = require('../bin/settings-rows.cjs');

const HOOK = path.join(__dirname, '..', 'bin', 'check-qol-arch-code.cjs');
const FIXTURES = path.join(__dirname, 'fixtures', 'settings-rows');
const PANEL = 'libs/gpui/src/settings_panel/view/example.rs';
const SURFACE = 'apps/tray/src/settings_surface/platform/example.rs';
const MESSAGE = /a settings row takes the mouse: give it \.on_click\(\.\.\), or \.readout\(\) when the keyboard cannot select it either/i;

const ROOT = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'qac-rows-')), 'qol-monorepo');
for (const [relative, content] of Object.entries({
    'Cargo.toml': '[workspace]\nmembers = ["libs/*", "apps/*"]\n',
    'libs/gpui/Cargo.toml': '[package]\nname = "qol-gpui"\n',
    'libs/gpui/src/lib.rs': 'pub mod settings_panel;\n',
    'apps/tray/Cargo.toml': '[package]\nname = "qol-tray"\n',
    'apps/tray/src/main.rs': 'fn main() {}\n',
})) {
    const file = path.join(ROOT, ...relative.split('/'));
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
}

function fixture(name) {
    return fs.readFileSync(path.join(FIXTURES, name), 'utf8');
}

function at(relative) {
    return path.join(ROOT, ...relative.split('/'));
}

function lines(content, marker) {
    return content.split('\n').flatMap((text, index) => (text.includes(marker) ? [index + 1] : []));
}

function found(relative, content) {
    return rows.findings(at(relative), content).map(finding => finding.line);
}

test('a row with no click in its chain, a later statement or a returned builder is found', () => {
    const content = fixture('failing.rs');
    assert.deepEqual(found(PANEL, content), lines(content, '"fail-'));
    assert.equal(lines(content, '"fail-').length, 7);
});

test('a row that always takes the click or the readout passes', () => {
    const content = fixture('passing.rs');
    assert.deepEqual(found(PANEL, content), []);
    assert.deepEqual(found(SURFACE, content), []);
});

test('the finding names the line, the rule and what to write', () => {
    const [finding] = rows.findings(at(PANEL), fixture('failing.rs'));
    assert.equal(finding.rule, 'row-pointer');
    assert.equal(finding.line, 4);
    assert.match(finding.message, /^Settings row without a mouse in example\.rs: on line 4, SettingsRow::rule\(\.\.\)/);
    assert.match(finding.message, MESSAGE);
    assert.match(finding.message, /\[qol-arch-code\] fix it in this edit/);
});

test('only the settings scope is read, and the row type itself is skipped', () => {
    const content = fixture('failing.rs');
    assert.deepEqual(found('libs/gpui/src/settings_panel/components/row.rs', content), []);
    assert.deepEqual(found('libs/gpui/src/kit/example.rs', content), []);
    assert.deepEqual(found('plugins/demo/src/ui/example.rs', content), []);
    assert.equal(found('libs/gpui/src/settings_panel/components/finder.rs', content).length, 7);
    assert.equal(found('libs/gpui/src/settings_panel/pages/mod.rs', content).length, 7);
});

test('a test file and a test-only module are not read', () => {
    const content = fixture('failing.rs');
    assert.deepEqual(found('libs/gpui/src/settings_panel/view/tests.rs', content), []);
    assert.deepEqual(found(PANEL, `#[cfg(test)]\nmod tests {\n${content}\n}\n`), []);
    assert.deepEqual(found(PANEL, ''), []);
});

test('a non-Rust file is not read', () => {
    assert.deepEqual(found('libs/gpui/src/settings_panel/view/example.txt', fixture('failing.rs')), []);
});

function hook(file, content) {
    const result = spawnSync('node', [HOOK], {
        input: JSON.stringify({ tool_name: 'Write', tool_input: { file_path: file, content }, cwd: ROOT }),
        encoding: 'utf8',
    });
    return { exitCode: result.status, stderr: result.stderr };
}

test('hook: an edit that leaves a bare row is denied and a clean one passes', () => {
    const denied = hook(at(PANEL), fixture('failing.rs'));
    assert.equal(denied.exitCode, 2);
    assert.match(denied.stderr, MESSAGE);
    assert.match(denied.stderr, /on line 4,/);
    assert.equal(hook(at(PANEL), fixture('passing.rs')).exitCode, 0);
});

test('hook: a bypass lets one edit through', () => {
    fs.mkdirSync(path.join(ROOT, '.claude'), { recursive: true });
    fs.writeFileSync(path.join(ROOT, '.claude', 'bypass-qol-arch-code'), '');
    assert.equal(hook(at(SURFACE), fixture('failing.rs')).exitCode, 0);
    assert.equal(hook(at(SURFACE), fixture('failing.rs')).exitCode, 2);
});

test('lint: a bare row is reported with or without a base, because the rule is about the code as it stands', () => {
    const { lintFile } = require(HOOK);
    const content = fixture('failing.rs');
    const file = at(PANEL);
    for (const baseline of [null, content, '']) {
        const messages = lintFile(file, content, baseline).filter(message => MESSAGE.test(message));
        assert.equal(messages.length, 7, String(baseline));
    }
    assert.deepEqual(lintFile(file, fixture('passing.rs'), content), []);
});

test('lint: a bare row is reported in a file that also holds a design finding', () => {
    const { lintFile } = require(HOOK);
    const content = `${fixture('failing.rs')}\nfn hovered(d: Div) -> Div {\n    d.hover(|s| s)\n}\n`;
    const messages = lintFile(at(PANEL), content, null);
    assert.equal(messages.filter(message => MESSAGE.test(message)).length, 7);
});
