'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { lintFile } = require('../bin/check-qol-arch-code.cjs');
const { newViolations, formatViolations } = require('../bin/qol-duplicate-regex-guard.cjs');
const { workspace, place, writeHook } = require('./added-guard-harness.cjs');

const FIXTURES = path.join(__dirname, 'fixtures', 'duplicate-regex');
const fixture = name => fs.readFileSync(path.join(FIXTURES, name), 'utf8').replace(/\r\n/g, '\n');
const PLUGIN = 'plugins/tasks';
const MANIFEST = { [`${PLUGIN}/.claude-plugin/plugin.json`]: '{}' };
const OWNER = `${PLUGIN}/core/pins.mjs`;
const TOOLS = `${PLUGIN}/core/tools.mjs`;
const OWNED = 'const WEB_LINK = /^https?:\\/\\/\\S+$/i;\n';
const NAMED = '1:WEB_LINK in pins.mjs:1';
const INLINE = '1:inline in pins.mjs:1';

function describe({ text }) {
    const [, name, , at] = /^(?:`([^`]+)`|an inline regex) is the same pattern as `([^`]+)` \((\S+)\)$/.exec(text);
    return `${name ?? 'inline'} in ${at}`;
}

function judge(content, { files = { [OWNER]: OWNED }, relative = TOOLS, baseline = null } = {}) {
    const root = workspace({ ...MANIFEST, ...files });
    const file = place(root, relative, content);
    return newViolations(file, baseline, content).map(violation => `${violation.line}:${describe(violation)}`);
}

const slip = version => ({ [OWNER]: fixture(`${version}/pins.mjs`) });

test('the kmrh47-skills #45 slip is refused and its fix passes', () => {
    assert.deepEqual(judge(fixture('slip/tools.mjs'), { files: slip('slip') }), ['2:WEB_LINK in pins.mjs:6']);
    assert.deepEqual(judge(fixture('fixed/tools.mjs'), { files: slip('fixed') }), []);
});

const refused = [
    ['the same regex under another name', 'const ADDRESS = /^https?:\\/\\/\\S+$/i;\n', ['1:ADDRESS in pins.mjs:1']],
    ['the same regex inline', 'const ok = url => /^https?:\\/\\/\\S+$/i.test(url);\n', [INLINE]],
    ['an exported regex', `export ${OWNED}`, [NAMED]],
    ['a typed regex', 'const WEB_LINK: RegExp = /^https?:\\/\\/\\S+$/i;\n', [NAMED]],
    ['a regex on the line after the equals sign', 'const WEB_LINK =\n    /^https?:\\/\\/\\S+$/i;\n', ['2:WEB_LINK in pins.mjs:1']],
    ['a declaration with no semicolon', OWNED.replace(';', ''), [NAMED]],
    ['a CRLF file', `\r\n${OWNED.replace('\n', '\r\n')}`, ['2:WEB_LINK in pins.mjs:1']],
    ['a copy that adds the g flag', 'const WEB_LINK = /^https?:\\/\\/\\S+$/gi;\n', [NAMED]],
    ['a copy inside a template value', 'const say = url => `ok ${/^https?:\\/\\/\\S+$/i.test(url)}`;\n', [INLINE]],
    ['two copies', `${OWNED}const ok = url => /^https?:\\/\\/\\S+$/i.test(url);\n`, [NAMED, '2:inline in pins.mjs:1']],
    ['a copy beside an equal comment', `${OWNED.trim()} // ${OWNED}`, [NAMED]],
];

for (const [name, content, expected] of refused) {
    test(`refused: ${name}`, () => assert.deepEqual(judge(content), expected));
}

const allowed = [
    ['another pattern', 'const WEB_LINK = /^https:\\/\\/\\S+$/i;\n'],
    ['a flag that changes what matches', 'const WEB_LINK = /^https?:\\/\\/\\S+$/;\n'],
    ['the regex in a comment', `// ${OWNED}`],
    ['the regex in a string', "const NOTE = 'const WEB_LINK = /^https?:\\/\\/\\S+$/i;';\n"],
    ['the regex in a template', `const NOTE = \`${OWNED}\`;\n`],
    ['a file with no regex', 'export const DAY = 1;\n'],
];

for (const [name, content] of allowed) {
    test(`allowed: ${name}`, () => assert.deepEqual(judge(content), []));
}

for (const [name, regex] of [
    ['one class', '/^[A-Za-z0-9_]+$/'],
    ['digits', '/^\\d+$/'],
    ['two parts', '/\\r?\\n/'],
    ['fixed text', '/\\.mjs$/'],
    ['fixed text with an anchor', '/^--dry-run$/'],
]) {
    test(`allowed: a pattern too small to be a rule, ${name}`, () => {
        const content = `const RULE = ${regex};\n`;
        assert.deepEqual(judge(content, { files: { [OWNER]: content } }), []);
    });
}

for (const [name, regex] of [
    ['a class between fixed text', '/^v[0-9]a$/'],
    ['a counted quantifier', '/^ab{2}c$/'],
    ['an alternation', '/^(?:vendor|third_party)\\//'],
    ['a slash inside a class', '/[\\\\/]platform[/]/'],
    ['a unicode property', '/^\\p{Lu}ab$/u'],
]) {
    test(`refused: ${name}`, () => {
        const content = `const RULE = ${regex};\n`;
        assert.deepEqual(judge(content, { files: { [OWNER]: content } }), ['1:RULE in pins.mjs:1']);
    });
}

const owners = [
    ['an inline regex in the other file', { [OWNER]: 'const ok = url => /^https?:\\/\\/\\S+$/i.test(url);\n' }],
    ['a regex declared inside a function', { [OWNER]: 'function ok(url) {\n    const LINK = /^https?:\\/\\/\\S+$/i;\n    return LINK.test(url);\n}\n' }],
    ['a value built from the regex', { [OWNER]: 'const SOURCE = /^https?:\\/\\/\\S+$/i.source;\n' }],
    ['a regex named only in a test file', { [`${PLUGIN}/tests/pins.test.mjs`]: OWNED }],
    ['a copied hook kit', { [`${PLUGIN}/hooks/_kit/cli.mjs`]: OWNED }],
    ['another package', { 'plugins/other/.claude-plugin/plugin.json': '{}', 'plugins/other/core/pins.mjs': OWNED }],
    ['a package nested in this one', { [`${PLUGIN}/web/package.json`]: '{}', [`${PLUGIN}/web/pins.mjs`]: OWNED }],
    ['a nested repository', { [`${PLUGIN}/clone/.git/HEAD`]: 'ref\n', [`${PLUGIN}/clone/pins.mjs`]: OWNED }],
    ['a dependency', { [`${PLUGIN}/node_modules/x/pins.mjs`]: OWNED }],
    ['a build output', { [`${PLUGIN}/dist/pins.mjs`]: OWNED }],
    ['a hidden folder', { [`${PLUGIN}/.cache/pins.mjs`]: OWNED }],
    ['a file in another language', { [`${PLUGIN}/core/pins.rs`]: OWNED }],
];

for (const [name, files] of owners) {
    test(`no owner: ${name}`, () => assert.deepEqual(judge(OWNED, { files }), []));
}

for (const manifest of ['package.json', 'Cargo.toml']) {
    test(`a package is also marked by ${manifest}`, () => {
        const files = { [`libs/a/${manifest}`]: '', 'libs/a/src/pins.ts': OWNED, 'libs/b/src/pins.ts': OWNED };
        assert.deepEqual(judge(OWNED, { files, relative: 'libs/a/ui/tools.tsx' }), ['1:WEB_LINK in ../src/pins.ts:1']);
    });
}

test('files outside any package share the repository root', () => {
    assert.deepEqual(judge(OWNED, { files: { 'scripts/a.mjs': OWNED }, relative: 'tools/b.mjs' }), ['1:WEB_LINK in ../scripts/a.mjs:1']);
});

for (const relative of ['tests/tools.mjs', 'core/tools.test.mjs', 'core/tools.d.ts', 'hooks/_kit/tools.mjs', 'node_modules/x/tools.mjs', 'core/tools.rs', 'core/tools.py']) {
    test(`not judged: ${relative}`, () => assert.deepEqual(judge(OWNED, { relative: `${PLUGIN}/${relative}` }), []));
}

for (const extension of ['js', 'jsx', 'ts', 'tsx', 'cjs', 'mts', 'cts']) {
    test(`judged: a .${extension} file`, () => assert.deepEqual(judge(OWNED, { relative: `${PLUGIN}/core/tools.${extension}` }), [NAMED]));
}

test('not judged: a file outside any repository, and an empty file', () => {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'qac-regex-'));
    place(folder, 'pins.mjs', OWNED);
    assert.deepEqual(newViolations(place(folder, 'tools.mjs', OWNED), null, OWNED), []);
    assert.deepEqual(judge(''), []);
});

test('only what the change adds is judged against a baseline', () => {
    assert.deepEqual(judge(OWNED, { baseline: OWNED }), []);
    assert.deepEqual(judge(`const DAY = 1;\n${OWNED}`, { baseline: OWNED }), []);
    assert.deepEqual(judge(OWNED, { baseline: 'const WEB_LINK = /^http:/;\n' }), [NAMED]);
    assert.deepEqual(judge(`${OWNED}const ok = url => /^https?:\\/\\/\\S+$/i.test(url);\n`, { baseline: OWNED }), ['2:inline in pins.mjs:1']);
});

test('the message names both places', () => {
    const root = workspace({ ...MANIFEST, [OWNER]: OWNED });
    const text = formatViolations(newViolations(place(root, TOOLS, OWNED), null, OWNED));
    assert.equal(text, '  line 1: `WEB_LINK` is the same pattern as `WEB_LINK` (pins.mjs:1)');
});

test('lint: qac lint reports the copy, and with a base only when the change added it', () => {
    const root = workspace({ ...MANIFEST, [OWNER]: OWNED });
    const file = place(root, TOOLS, OWNED);
    const messages = lintFile(file, OWNED, null);
    assert.equal(messages.length, 1);
    assert.match(messages[0], /duplicate regex violation/);
    assert.match(messages[0], /Enforcement: duplicate regex guard/);
    assert.deepEqual(lintFile(file, OWNED, OWNED), []);
    assert.equal(lintFile(file, OWNED, '').length, 1);
});

test('lint: a repository outside qol-tools is judged too', () => {
    const root = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'qac-regex-')), 'kmrh47-skills');
    for (const [relative, content] of Object.entries({ '.git/HEAD': 'ref\n', ...MANIFEST, [OWNER]: OWNED })) place(root, relative, content);
    assert.equal(lintFile(place(root, TOOLS, OWNED), OWNED, null).length, 1);
});

test('lint: an earlier guard in the sequence still reports', () => {
    const loop = "async function run(items) {\n  const first = await write(items[0])\n  for (const item of items) await write(item)\n  return items.length\n}\n";
    const root = workspace({ ...MANIFEST, [OWNER]: OWNED });
    const content = OWNED + loop;
    const messages = lintFile(place(root, TOOLS, content), content, null);
    assert.equal(messages.length, 2);
    assert.match(messages[0], /ignored result violation/);
    assert.match(messages[1], /duplicate regex violation/);
});

test('hook: an edit is not blocked, since a rule moves to its owner one file at a time', () => {
    const root = workspace({ ...MANIFEST, [OWNER]: OWNED });
    const result = writeHook(place(root, TOOLS), OWNED);
    assert.equal(result.status, 0);
    assert.equal(result.stderr, '');
});
