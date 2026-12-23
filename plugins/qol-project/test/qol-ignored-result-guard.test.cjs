'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const { lintFile } = require('../bin/check-qol-arch-code.cjs');
const { newViolations, formatViolations } = require('../bin/qol-ignored-result-guard.cjs');
const { workspace, place, writeHook, editHook } = require('./added-guard-harness.cjs');

const ROOT = workspace();
const at = relative => path.join(ROOT, relative);
const FILE = at('libs/sessions-engine/src/switchboard/plugin/register.tsx');
const FIXTURES = path.join(__dirname, 'fixtures', 'ignored-result');
const fixture = name => fs.readFileSync(path.join(FIXTURES, name), 'utf8').replace(/\r\n/g, '\n');
const SLIP = fixture('slip.tsx');
const FIXED = fixture('fixed.tsx');

const found = (content, baseline = null, file = FILE) =>
    newViolations(file, baseline, content).map(violation => `${violation.line}:${violation.key.replace('\u0000', ' over ')}`);

const READ = 'const first = await write(items[0])\n';
const fn = body => `async function run(items, ids) {\n${READ}${body}}\n`;

test('the PR #668 slip is refused and its fix passes', () => {
    assert.deepEqual(found(SLIP), ['11:recordRun over found']);
    assert.deepEqual(found(FIXED), []);
});

const refused = [
    ['a braced body', fn('  for (const item of items) {\n    await write(item)\n  }\n  return items.length\n'), ['6:write over items']],
    ['a body on the next line', fn('  for (const item of items)\n    await write(item)\n  return items.length\n'), ['5:write over items']],
    ['a Set counted by size', fn('  for (const id of ids) await write(id)\n  return ids.size\n'), ['4:write over ids']],
    ['a member iterable', fn('  for (const item of this.queue) await write(item)\n  return this.queue.length\n'), ['4:write over this.queue']],
    ['for await', fn('  for await (const item of items) await write(item)\n  return items.length\n'), ['4:write over items']],
    ['a let binding', fn('  for (let item of items) await write(item);\n  return items.length;\n'), ['4:write over items']],
    ['a call with a catch chained', fn('  for (const item of items) await write(item).catch(() => undefined)\n  return items.length\n'), ['4:write over items']],
    ['a method callee', 'async function run(items) {\n  if (!(await $.fs.write(items[0]))) return 0\n  for (const item of items) await $.fs.write(item)\n  return items.length\n}\n', ['4:$.fs.write over items']],
    ['a statement after a semicolon', fn('  for (const item of items) { log(item); await write(item) }\n  return items.length\n'), ['4:write over items']],
    ['two dropped callees', 'async function run(items) {\n  const a = await write(1)\n  const b = await send(1)\n  for (const item of items) {\n    await write(item)\n    await send(item)\n  }\n  return items.length\n}\n', ['8:write over items', '8:send over items']],
    ['a callee read through an arrow', 'const all = items => items.map(item => write(item))\nasync function run(items) {\n  for (const item of items) await write(item)\n  return items.length\n}\n', ['4:write over items']],
];

for (const [name, content, expected] of refused) {
    test(`refused: ${name}`, () => assert.deepEqual(found(content), expected));
}

const allowed = [
    ['a callee whose result the file never reads', 'async function run(items) {\n  for (const item of items) await fs.promises.writeFile(item, "")\n  return items.length\n}\n'],
    ['each result kept', fn('  let done = 0\n  for (const item of items) {\n    if ((await write(item)) !== undefined) done += 1\n  }\n  return done\n')],
    ['each result assigned', fn('  for (const item of items) {\n    const ok = await write(item)\n    if (!ok) return -1\n  }\n  return items.length\n')],
    ['each result pushed', fn('  const out = []\n  for (const item of items) out.push(await write(item))\n  return items.length\n')],
    ['another collection returned', fn('  for (const item of items) await write(item)\n  return ids.length\n')],
    ['a count outside the enclosing block', 'async function run(items) {\n  const r = await write(1)\n  {\n    for (const item of items) await write(item)\n  }\n  return items.length\n}\n'],
    ['a length returned in another function', fn('  for (const item of items) await write(item)\n}\nfunction size(items) {\n  return items.length\n')],
    ['a call iterable', fn('  for (const item of pick(items)) await write(item)\n  return pick(items).length\n')],
    ['a for..in loop', fn('  for (const key in items) await write(key)\n  return items.length\n')],
    ['a result assigned across a line break', fn('  for (const item of items) {\n    const ok =\n      await write(item)\n    if (!ok) return -1\n  }\n  return items.length\n')],
    ['a call that is not awaited', fn('  for (const item of items) write(item)\n  return items.length\n')],
    ['the shape inside a comment', fn('  // for (const item of items) await write(item)\n  // return items.length\n')],
    ['the shape inside a template', fn('  const text = `for (const item of items) await write(item)\n  return items.length`\n')],
    ['a regex literal holding a quote before the loop', fn('  const quote = /\'/\n  for (const item of items) await write(item)\n  return 0\n')],
];

for (const [name, content] of allowed) {
    test(`allowed: ${name}`, () => assert.deepEqual(found(content), []));
}

test('a regex literal holding a quote does not hide the shape after it', () => {
    assert.deepEqual(found(fn('  const quote = /\'/\n  for (const item of items) await write(item)\n  return items.length\n')), ['5:write over items']);
});

for (const relative of [
    'libs/sessions-engine/src/switchboard/plugin/register.test.tsx',
    'libs/x/src/run.spec.ts',
    'libs/x/tests/run.ts',
    'libs/x/__tests__/run.ts',
    'vendor/x/run.js',
    'node_modules/x/run.js',
    'libs/x/src/types.d.ts',
    'libs/x/src/run.rs',
    'libs/x/src/run.py',
]) {
    test(`not judged: ${relative}`, () => assert.deepEqual(found(SLIP, null, at(relative)), []));
}

for (const extension of ['.ts', '.js', '.mjs', '.cjs', '.jsx']) {
    test(`judged: a ${extension} file`, () => assert.deepEqual(found(SLIP, null, at(`libs/x/src/run${extension}`)), ['11:recordRun over found']));
}

test('only what the edit adds is refused', () => {
    assert.deepEqual(found(SLIP, SLIP), []);
    assert.deepEqual(found(SLIP, FIXED), ['11:recordRun over found']);
    const twice = `${SLIP}\nasync function again(found) {\n  for (const key of found) await recordRun($, 'done', [key])\n  return found.length\n}\n`;
    assert.deepEqual(found(twice, SLIP), ['16:recordRun over found']);
});

test('the message names the loop, the dropped call and the count', () => {
    const text = formatViolations(newViolations(FILE, null, SLIP));
    assert.match(text, /line 11: the loop over `found` \(line 10\) drops what `recordRun\(\.\.\)` returns, then `return found\.length` counts every call as a success/);
});

test('hook: a Write that adds the slip is blocked and its fix passes', () => {
    const file = place(ROOT, 'libs/hook-write/src/register.tsx');
    const blocked = writeHook(file, SLIP);
    assert.equal(blocked.status, 2);
    assert.match(blocked.stderr, /ignored result violation/);
    assert.match(blocked.stderr, /Enforcement: ignored result guard/);
    assert.match(blocked.stderr, /bypass-qol-arch-code/);
    assert.equal(writeHook(file, FIXED).status, 0);
});

test('hook: an Edit that turns the fix into the slip is blocked', () => {
    const file = place(ROOT, 'libs/hook-edit/src/register.tsx', FIXED);
    const result = editHook(
        file,
        "  let marked = 0\n  for (const key of closedUnder(new Set(agentIds), listed.records)) {\n    if ((await recordRun($, 'done', ['--key', key, '--reason', 'Closed by the user.'])) !== undefined) marked += 1\n  }\n  return marked\n",
        "  const found = closedUnder(new Set(agentIds), listed.records)\n  for (const key of found) await recordRun($, 'done', ['--key', key])\n  return found.length\n",
    );
    assert.equal(result.status, 2);
    assert.match(result.stderr, /ignored result violation/);
});

test('hook: an unrelated edit to a file that already holds the slip passes', () => {
    const file = place(ROOT, 'libs/hook-debt/src/register.tsx', SLIP);
    assert.equal(editHook(file, "  if (!Array.isArray(listed?.records)) return 0\n", "  if (!Array.isArray(listed?.records)) return -1\n").status, 0);
});

test('hook: the bypass marker lets one edit through and then locks again', () => {
    const root = workspace();
    const file = place(root, 'libs/bypass/src/register.tsx');
    const marker = place(root, '.claude/bypass-qol-arch-code', '');
    assert.equal(writeHook(file, SLIP).status, 0);
    assert.equal(fs.existsSync(marker), false);
    assert.equal(writeHook(file, SLIP).status, 2);
});

test('hook: an earlier check in the sequence still fires on a script file', () => {
    const root = workspace({ 'Cargo.toml': '[workspace]\nmembers = ["libs/*"]\n' });
    const crate = path.join(root, 'libs', 'quoted-lines');
    fs.cpSync(path.join(__dirname, 'fixtures', 'quoted-lines'), crate, { recursive: true });
    const result = writeHook(path.join(crate, 'src', 'plugin', 'register.tsx'), SLIP);
    assert.equal(result.status, 2);
    assert.match(result.stderr, /quoted line violation/);
    assert.doesNotMatch(result.stderr, /ignored result violation/);
});

test('hook: a Rust file still reaches the Rust checks after this filter', () => {
    const file = place(ROOT, 'apps/tray/src/fixes/mod.rs');
    const result = writeHook(file, 'fn heal_icons() {}\n');
    assert.equal(result.status, 2);
    assert.match(result.stderr, /heal violation/);
});

test('lint: qac lint reports the slip, and with a base only when the change added it', () => {
    const file = at('libs/lint/src/register.tsx');
    const messages = lintFile(file, SLIP, null);
    assert.equal(messages.length, 1);
    assert.match(messages[0], /ignored result violation/);
    assert.deepEqual(lintFile(file, SLIP, SLIP), []);
    assert.equal(lintFile(file, SLIP, FIXED).length, 1);
    assert.deepEqual(lintFile(file, FIXED, null), []);
});

test('a result read inside a template interpolation counts as read', () => {
    const content = 'async function run(items) {\n  log(`first: ${await write(items[0])}`)\n  for (const item of items) await write(item)\n  return items.length\n}\n';
    assert.deepEqual(found(content), ['4:write over items']);
});

test('a brace, a quote or a template inside an interpolation does not end the template', () => {
    const content = fn('  const text = `${pick({ a: "}" })} ${`${items}`} it\'s`\n  for (const item of items) await write(item)\n  return items.length\n');
    assert.deepEqual(found(content), ['5:write over items']);
});
