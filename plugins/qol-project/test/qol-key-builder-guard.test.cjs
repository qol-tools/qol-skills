'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { lintFile } = require('../bin/check-qol-arch-code.cjs');
const { newViolations } = require('../bin/qol-key-builder-guard.cjs');
const { workspace, place, writeHook, editHook } = require('./added-guard-harness.cjs');

const FIXTURES = path.join(__dirname, 'fixtures', 'key-builder');
const fixture = name => fs.readFileSync(path.join(FIXTURES, name), 'utf8').replace(/\r\n/g, '\n');
const TURN = fixture('slip/core/turn.mjs');
const SLIP = fixture('slip/core/tasks.mjs');
const FIXED = fixture('fixed/core/tasks.mjs');
const OWNER = 'export function refKey(ref) {\n    return `${ref.kind}:${ref.name.toLowerCase()}`;\n}\n';
const FOUND = '`partyKey` builds the same string as `refKey` (turn.mjs:1)';

function plugin(files = {}) {
    const placed = Object.entries(files).map(([name, content]) => [`plugins/tasks/${name}`, content]);
    return path.join(workspace({ 'plugins/tasks/.claude-plugin/plugin.json': '{}', ...Object.fromEntries(placed) }), 'plugins', 'tasks');
}

function found(content, { owner = OWNER, ownerFile = 'core/turn.mjs', file = 'core/tasks.mjs', baseline = null } = {}) {
    return newViolations(path.join(plugin({ [ownerFile]: owner }), file), baseline, content).map(violation => violation.text);
}

test('the PR #45 slip is refused and its fix passes', () => {
    assert.deepEqual(found(SLIP, { owner: TURN }), [FOUND]);
    assert.deepEqual(found(FIXED, { owner: TURN }), []);
});

const refused = [
    ['an arrow', 'const partyKey = party => `${party.kind}:${party.name.toLowerCase()}`;\n'],
    ['an arrow without a semicolon', 'const partyKey = party => `${party.kind}:${party.name.toLowerCase()}`\nconst other = 1\n'],
    ['an arrow on its own line', 'const partyKey = party =>\n    `${party.kind}:${party.name.toLowerCase()}`;\n'],
    ['an exported arrow with a block body', 'export const partyKey = (party) => {\n    return `${party.kind}:${party.name.toLowerCase()}`;\n};\n'],
    ['an arrow in parentheses', 'const partyKey = party => (`${party.kind}:${party.name.toLowerCase()}`);\n'],
    ['a default export', 'export default function partyKey(party) {\n    return `${party.kind}:${party.name.toLowerCase()}`;\n}\n'],
    ['a concatenation', "function partyKey(party) {\n    return party.kind + ':' + party.name.toLowerCase();\n}\n"],
    ['a joined array', "function partyKey(party) {\n    return [party.kind, party.name.toLowerCase()].join(':');\n}\n"],
    ['a destructured parameter', 'function partyKey({ kind, name }) {\n    return `${kind}:${name.toLowerCase()}`;\n}\n'],
    ['a renamed destructured field', 'function partyKey({ kind: k, name: n }) {\n    return `${k}:${n.toLowerCase()}`;\n}\n'],
    ['a parameter the key does not use', 'function partyKey(task, party) {\n    return `${party.kind}:${party.name.toLowerCase()}`;\n}\n'],
    ['other spacing and a comment before it', '// the key\nfunction partyKey(party) {\n    return `${ party.kind }:${ party.name.toLowerCase() }`\n}\n'],
];

for (const [name, content] of refused) {
    test(`refused: ${name}`, () => assert.deepEqual(found(content), [FOUND]));
}

test('refused: TypeScript annotations', () => {
    const typed = 'export function partyKey(party: Party): string {\n    return `${party.kind}:${party.name.toLowerCase()}`;\n}\n';
    const arrow = 'const partyKey = (party: Party): string => `${party.kind}:${party.name.toLowerCase()}`;\n';
    for (const content of [typed, arrow]) assert.deepEqual(found(content, { file: 'core/tasks.ts' }), [FOUND]);
});

test('refused: two bare parameters under the same names', () => {
    const owner = 'export const at = (row, col) => `${row}:${col}`;\n';
    assert.deepEqual(found('const cell = (row, col) => `${row}:${col}`;\n', { owner }), ['`cell` builds the same string as `at` (turn.mjs:1)']);
});

test('refused: a copy in the same file', () => {
    assert.deepEqual(found(`${OWNER}\n${SLIP}`, { owner: '' }), [
        '`refKey` builds the same string as `partyKey` (line 5)',
        '`partyKey` builds the same string as `refKey` (line 1)',
    ]);
});

const allowed = [
    ['another separator', 'function partyKey(party) {\n    return `${party.kind}/${party.name.toLowerCase()}`;\n}\n'],
    ['another field', 'function partyKey(party) {\n    return `${party.kind}:${party.id.toLowerCase()}`;\n}\n'],
    ['another normalisation', 'function partyKey(party) {\n    return `${party.kind}:${party.name.trim()}`;\n}\n'],
    ['a longer string', 'function partyKey(party) {\n    return `task:${party.kind}:${party.name.toLowerCase()}`;\n}\n'],
    ['a call to the owner', "import {refKey} from './turn.mjs';\nfunction partyKey(party) {\n    return refKey(party);\n}\n"],
    ['a statement before the return', 'function partyKey(party) {\n    check(party);\n    return `${party.kind}:${party.name.toLowerCase()}`;\n}\n'],
    ['a default value', "function partyKey(party = {kind: 'pr', name: ''}) {\n    return `${party.kind}:${party.name.toLowerCase()}`;\n}\n"],
    ['a method', 'class Party {\n    key(party) {\n        return `${party.kind}:${party.name.toLowerCase()}`;\n    }\n}\n'],
    ['a function inside another', 'function outer() {\n    function partyKey(party) {\n        return `${party.kind}:${party.name.toLowerCase()}`;\n    }\n}\n'],
    ['the shape inside a comment', '/*\nfunction partyKey(party) {\n    return `${party.kind}:${party.name.toLowerCase()}`;\n}\n*/\n'],
];

for (const [name, content] of allowed) {
    test(`allowed: ${name}`, () => assert.deepEqual(found(content), []));
}

const samePair = [
    ['two bare parameters under other names', 'export const at = (row, col) => `${row}:${col}`;\n', 'const address = (host, port) => `${host}:${port}`;\n'],
    ['one value in a string', 'export const text = value => `${value.name}\\n`;\n', 'const line = item => `${item.name}\\n`;\n'],
    ['a name from the file around it', 'const ROOT = 1;\nexport const at = one => `${ROOT}/${one.name}`;\n', 'const ROOT = 2;\nconst to = one => `${ROOT}/${one.name}`;\n'],
    ['a sum without text', 'export const area = one => one.x + one.y;\n', 'const total = one => one.x + one.y;\n'],
];

for (const [name, owner, content] of samePair) {
    test(`allowed: ${name}`, () => assert.deepEqual(found(content, { owner }), []));
}

test('allowed: the same key in another package', () => {
    const root = workspace({
        'plugins/a/.claude-plugin/plugin.json': '{}',
        'plugins/a/turn.mjs': OWNER,
        'plugins/b/.claude-plugin/plugin.json': '{}',
        'package.json': '{}',
        'own.mjs': '',
    });
    assert.deepEqual(newViolations(path.join(root, 'plugins/b/tasks.mjs'), null, SLIP), []);
    assert.deepEqual(newViolations(path.join(root, 'own.mjs'), null, SLIP), []);
});

for (const file of ['core/tasks.test.mjs', 'tests/tasks.mjs', 'node_modules/x/tasks.mjs', 'core/tasks.d.ts', 'core/tasks.rs']) {
    test(`not judged: ${file}`, () => assert.deepEqual(found(SLIP, { file }), []));
}

for (const ownerFile of ['tests/turn.mjs', 'dist/turn.mjs', 'node_modules/x/turn.mjs', '.cache/turn.mjs']) {
    test(`not an owner: ${ownerFile}`, () => assert.deepEqual(found(SLIP, { ownerFile }), []));
}

test('only what the edit adds is refused', () => {
    assert.deepEqual(found(`${SLIP}\nexport const more = 1;\n`, { baseline: SLIP }), []);
    assert.deepEqual(found(SLIP, { baseline: FIXED }), [FOUND]);
});

test('hook: a Write and an Edit that add the slip are blocked, and the fix passes', () => {
    const file = path.join(plugin({ 'core/turn.mjs': TURN, 'core/tasks.mjs': FIXED }), 'core', 'tasks.mjs');
    const blocked = writeHook(file, SLIP);
    assert.equal(blocked.status, 2);
    assert.match(blocked.stderr, /duplicate key builder violation/);
    assert.match(blocked.stderr, /line 1: `partyKey` builds the same string as `refKey` \(turn\.mjs:1\)/);
    assert.match(blocked.stderr, /Enforcement: duplicate key builder guard/);
    assert.match(blocked.stderr, /bypass-qol-arch-code/);
    assert.equal(writeHook(file, FIXED).status, 0);
    assert.equal(editHook(file, "import {refKey} from './turn.mjs';\n", SLIP.slice(0, SLIP.indexOf('export'))).status, 2);
});

test('hook: an unrelated edit to a file that already holds the copy passes', () => {
    const file = path.join(plugin({ 'core/turn.mjs': TURN, 'core/tasks.mjs': SLIP }), 'core', 'tasks.mjs');
    assert.equal(editHook(file, 'const gone', 'const removed').status, 0);
});

test('hook: the bypass marker lets one edit through and then locks again', () => {
    const root = plugin({ 'core/turn.mjs': TURN });
    const file = path.join(root, 'core', 'tasks.mjs');
    const marker = place(path.dirname(path.dirname(root)), '.claude/bypass-qol-arch-code', '');
    assert.equal(writeHook(file, SLIP).status, 0);
    assert.equal(fs.existsSync(marker), false);
    assert.equal(writeHook(file, SLIP).status, 2);
});

test('hook: the ignored result guard still fires before it', () => {
    const file = path.join(plugin({ 'core/turn.mjs': TURN }), 'core', 'tasks.mjs');
    const loop = 'async function run(items) {\n  const first = await write(items[0])\n  for (const item of items) await write(item)\n  return items.length\n}\n';
    assert.match(writeHook(file, `${loop}${SLIP}`).stderr, /ignored result violation/);
});

test('qac lint reports it in a repository outside qol, where the edit hook stays silent', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'key-builder-'));
    place(root, '.git/config', '[remote "origin"]\n    url = https://github.com/someone/skills.git\n');
    place(root, 'core/turn.mjs', TURN);
    const file = place(root, 'core/tasks.mjs', SLIP);
    assert.match(lintFile(file, SLIP).join('\n'), /duplicate key builder violation/);
    assert.deepEqual(lintFile(file, SLIP, SLIP), []);
    assert.deepEqual(lintFile(file, FIXED), []);
    assert.equal(writeHook(file, SLIP).status, 0);
});
