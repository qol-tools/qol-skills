'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { lintFile } = require('../bin/check-qol-arch-code.cjs');
const { newViolations, timeFormats } = require('../bin/qol-time-format-guard.cjs');
const { workspace, place, writeHook } = require('./added-guard-harness.cjs');

const FIXTURES = path.join(__dirname, 'fixtures', 'time-format');
const TOOLS = 'plugins/tasks/core/tools.mjs';
const TEXT = 'plugins/tasks/core/text.mjs';
const MANIFEST = { 'plugins/tasks/.claude-plugin/plugin.json': '{}' };
const CLOCK = 'export const clock = d => `${two(d.getHours())}:${two(d.getMinutes())}`;\n';

const keys = content => timeFormats(content).map(format => format.key);

function judge(content, { others = { [TEXT]: CLOCK }, relative = TOOLS, baseline = null } = {}) {
    const file = place(workspace({ ...MANIFEST, ...others }), relative, content);
    return newViolations(file, baseline, content).map(violation => `${violation.line}:${violation.key}`);
}

function incident(shape, relative) {
    const root = workspace();
    fs.cpSync(path.join(FIXTURES, shape), root, { recursive: true });
    const file = path.join(root, relative);
    return newViolations(file, null, fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n')).map(({ line, key, text }) => ({ line, key, text }));
}

test('fixture: the PR #45 slip is reported in both files and its fix passes', () => {
    assert.deepEqual(incident('slip', TOOLS), [{ line: 6, key: 'local Hours:Minutes', text: 'the local Hours:Minutes format is also built by hand in text.mjs:12' }]);
    assert.deepEqual(incident('slip', TEXT).map(found => found.line), [12]);
    assert.deepEqual(incident('fixed', TOOLS), []);
    assert.deepEqual(incident('fixed', TEXT), []);
});

const read = [
    ['a template', '`${pad(d.getHours())}:${pad(d.getMinutes())}`', ['local Hours:Minutes']],
    ['a template without padding', '`${d.getHours()}:${d.getMinutes()}`', ['local Hours:Minutes']],
    ['a template inside a template', '`at ${on ? `${pad(d.getHours())}:${pad(d.getMinutes())}` : ""}`', ['local Hours:Minutes']],
    ['concatenation', "pad(d.getHours()) + ':' + pad(d.getMinutes())", ['local Hours:Minutes']],
    ['concatenation with padStart', "String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0')", ['local Hours:Minutes']],
    ['a joined list', "[d.getHours(), d.getMinutes()].map(n => String(n).padStart(2, '0')).join(':')", ['local Hours:Minutes']],
    ['a joined list of padded calls', "[pad(d.getHours()), pad(d.getMinutes())].join(':')", ['local Hours:Minutes']],
    ['seconds', '`${d.getHours()}:${d.getMinutes()}:${d.getSeconds()}`', ['local Hours:Minutes:Seconds']],
    ['UTC', '`${d.getUTCHours()}:${d.getUTCMinutes()}`', ['UTC Hours:Minutes']],
    ['a day', '`${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`', ['local FullYear-Month-Date']],
    ['a day and a clock as two formats', '`${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`', ['local FullYear-Month-Date', 'local Hours:Minutes']],
    ['a range as two formats', '`${a.getHours()}:${a.getMinutes()}-${b.getHours()}:${b.getMinutes()}`', ['local Hours:Minutes', 'local Hours:Minutes']],
];

for (const [name, expression, expected] of read) {
    test(`read: ${name}`, () => assert.deepEqual(keys(`export const at = d => ${expression};\n`), expected));
}

const NAMED = 'function at(d) {\n    const hours = pad(d.getHours());\n    const minutes = pad(d.getMinutes());\n    return `${hours}:${minutes}`;\n}\n';

test('read: units held in names', () => {
    assert.deepEqual(keys(NAMED), ['local Hours:Minutes']);
    assert.deepEqual(keys(NAMED.replace(/;/g, '')), ['local Hours:Minutes']);
    assert.deepEqual(keys('const h = d.getHours(), m = d.getMinutes();\nconst at = h + ":" + m;\n'), ['local Hours:Minutes']);
});

const notRead = [
    ['minutes since midnight', 'const m = d.getHours() * 60 + d.getMinutes();\n'],
    ['minutes since midnight in one slot', 'const m = `${d.getHours() * 60 + d.getMinutes()}`;\n'],
    ['a date built from units', 'const day = new Date(d.getFullYear(), d.getMonth(), d.getDate());\n'],
    ['a list that is not joined', 'const parts = [d.getHours(), d.getMinutes()];\n'],
    ['one unit', 'const hour = `${d.getHours()}h`;\n'],
    ['units in two statements', 'const a = `${d.getHours()}`;\nconst b = `${d.getMinutes()}`;\n'],
    ['a line comment', '// `${d.getHours()}:${d.getMinutes()}`\n'],
    ['a block comment', '/* pad(d.getHours()) + ":" + pad(d.getMinutes()) */\n'],
    ['a string', "const text = 'd.getHours() + \":\" + d.getMinutes()';\n"],
    ['a built-in format', 'const day = d.toISOString().slice(0, 10);\n'],
    ['a name used after its scope ends', `${NAMED.replace(/ {4}return.*\n/, '')}const span = (hours, minutes) => \`\${hours}:\${minutes}\`;\n`],
    ['a name assigned again', 'let hours = d.getHours();\nlet minutes = d.getMinutes();\nhours = 1;\nconst span = `${hours}:${minutes}`;\n'],
    ['a name that holds a sum', 'const hours = d.getHours() * 60;\nconst minutes = d.getMinutes();\nconst span = `${hours}:${minutes}`;\n'],
];

for (const [name, content] of notRead) {
    test(`not read: ${name}`, () => assert.deepEqual(keys(content), []));
}

test('refused: another spelling of a format the package builds', () => {
    assert.deepEqual(judge(NAMED), ['4:local Hours:Minutes']);
    assert.deepEqual(judge("const at = d => pad(d.getHours()) + ':' + pad(d.getMinutes());\n"), ['1:local Hours:Minutes']);
});

test('refused: every copy is named', () => {
    const root = workspace({ ...MANIFEST, [TEXT]: CLOCK, 'plugins/tasks/hooks/band.jsx': `\n${CLOCK}` });
    const file = place(root, TOOLS, CLOCK);
    const [violation] = newViolations(file, null, CLOCK);
    assert.match(violation.text, /text\.mjs:1/);
    assert.match(violation.text, /\.\.\/hooks\/band\.jsx:2/);
});

const allowed = [
    ['the only builder in the package', { others: {} }],
    ['another separator', { others: { [TEXT]: CLOCK.replace('}:$', '}.$') } }],
    ['a clock with seconds', { others: { [TEXT]: 'export const clock = d => `${d.getHours()}:${d.getMinutes()}:${d.getSeconds()}`;\n' } }],
    ['another zone', { others: { [TEXT]: CLOCK.replace(/get/g, 'getUTC') } }],
    ['a copy in another package', { others: { 'plugins/other/.claude-plugin/plugin.json': '{}', 'plugins/other/text.mjs': CLOCK } }],
    ['a copy in a test', { others: { 'plugins/tasks/tests/text.test.mjs': CLOCK } }],
    ['a copy in built output', { others: { 'plugins/tasks/dist/text.mjs': CLOCK } }],
    ['a test file', { relative: 'plugins/tasks/tests/tools.test.mjs' }],
    ['a file that is not a script', { relative: 'plugins/tasks/core/tools.md' }],
];

for (const [name, options] of allowed) {
    test(`allowed: ${name}`, () => assert.deepEqual(judge(CLOCK, options), []));
}

test('only what the change adds is judged against a baseline', () => {
    assert.deepEqual(judge(CLOCK, { baseline: CLOCK }), []);
    assert.deepEqual(judge(`${CLOCK}${CLOCK}`, { baseline: CLOCK }), ['2:local Hours:Minutes']);
    assert.deepEqual(judge(CLOCK, { baseline: 'export const x = 1;\n' }), ['1:local Hours:Minutes']);
});

test('lint: qac lint reports the copy with the guard reference, also outside qol repositories', () => {
    const foreign = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'qac-clock-')), 'tools-repo');
    for (const root of [workspace(), foreign]) {
        for (const [relative, content] of Object.entries({ ...MANIFEST, [TEXT]: CLOCK })) place(root, relative, content);
        const file = place(root, TOOLS, CLOCK);
        const messages = lintFile(file, CLOCK, null);
        assert.equal(messages.length, 1);
        assert.match(messages[0], /duplicate time format violation/);
        assert.match(messages[0], /"Enforcement: duplicate time format guard"/);
        assert.deepEqual(lintFile(file, CLOCK, CLOCK), []);
    }
});

test('lint: a file that breaks two script rules reports both', () => {
    const root = workspace({ ...MANIFEST, [TEXT]: `export const LINK = /^https?:\\/\\/\\S+$/i;\n${CLOCK}` });
    const content = `const LINK = /^https?:\\/\\/\\S+$/i;\n${CLOCK}`;
    const messages = lintFile(place(root, TOOLS, content), content, null);
    assert.equal(messages.length, 2);
    assert.match(messages[0], /duplicate regex violation/);
    assert.match(messages[1], /duplicate time format violation/);
});

test('lint: a bypass marker changes nothing and stays', () => {
    const root = workspace({ ...MANIFEST, [TEXT]: CLOCK });
    const file = place(root, TOOLS, CLOCK);
    const marker = place(root, 'plugins/tasks/core/.claude/bypass-qol-arch-code', '');
    assert.equal(lintFile(file, CLOCK, null).length, 1);
    assert.equal(fs.existsSync(marker), true);
});

test('hook: an edit is not blocked, since the shared function is written before the copy is removed', () => {
    const root = workspace({ ...MANIFEST, [TEXT]: CLOCK });
    assert.equal(writeHook(path.join(root, TOOLS), CLOCK).status, 0);
});

test('hook: an earlier script guard still blocks', () => {
    const root = workspace(MANIFEST);
    const slip = fs.readFileSync(path.join(__dirname, 'fixtures', 'ignored-result', 'slip.tsx'), 'utf8');
    const blocked = writeHook(place(root, 'plugins/tasks/core/run.tsx'), slip);
    assert.equal(blocked.status, 2);
    assert.match(blocked.stderr, /ignored result violation/);
});
