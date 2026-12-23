'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { lintFile } = require('../bin/check-qol-arch-code.cjs');
const { newViolations, formatViolations } = require('../bin/qol-stale-snapshot-guard.cjs');
const { workspace, place, writeHook, editHook } = require('./added-guard-harness.cjs');

const ROOT = workspace();
const at = relative => path.join(ROOT, relative);
const FILE = at('plugins/tasks/core/links.mjs');
const FIXTURES = path.join(__dirname, 'fixtures', 'stale-snapshot');
const fixture = name => fs.readFileSync(path.join(FIXTURES, name), 'utf8').replace(/\r\n/g, '\n');
const SLIP = fixture('slip.mjs');
const FIXED = fixture('fixed.mjs');

const found = (content, baseline = null, file = FILE) =>
    newViolations(file, baseline, content).map(violation => `${violation.line}:${violation.key.split('\u0000').join(' ')}`);

const fn = body => `function update(file, input) {\n${body}}\n`;
const READ = '  const state = JSON.parse(readFileSync(file, "utf8"));\n';
const RUN = '  const ran = spawnSync("gh", input);\n';
const WRITE = '  writeFileSync(file, JSON.stringify({ ...state, out: ran.stdout }));\n';
const HIT = ['4:state file writeFileSync'];

test('the kmrh47-skills PR #45 slip is refused and its fix passes', () => {
    assert.deepEqual(found(SLIP), ['20:before file writeJsonAtomic']);
    assert.deepEqual(found(FIXED), []);
});

const refused = [
    ['a spread of the old copy', fn(READ + RUN + WRITE), HIT],
    ['the old copy inside a template', fn(`${READ}${RUN}  writeFileSync(file, \`\${JSON.stringify({ ...state, ran })}\\n\`);\n`), HIT],
    ['the old copy inside a nested template', fn(`${READ}${RUN}  writeFileSync(file, \`\${ran ? \`\${state.a}\` : ''}\`);\n`), HIT],
    ['a changed copy', fn(`${READ}${RUN}  state.out = ran.stdout;\n  writeFileSync(file, JSON.stringify(state));\n`), ['5:state file writeFileSync']],
    ['a copy changed in place and passed whole', fn(`  const state = readJson(file);\n${RUN}  state.out = ran.stdout;\n  writeJson(file, state);\n`), ['5:state file writeJson']],
    ['a copy changed by a mutator and passed whole', fn(`  const state = readJson(file);\n${RUN}  state.push(ran);\n  writeJson(file, state);\n`), ['5:state file writeJson']],
    ['a value built from the old copy after the call', fn(`${READ}${RUN}  const next = { ...state, ran };\n  writeFileSync(file, JSON.stringify(next));\n`), ['5:state file writeFileSync']],
    ['a field set from the old copy after the call', fn(`${READ}${RUN}  const next = {};\n  next.items = state.items;\n  writeFileSync(file, JSON.stringify(next));\n`), ['6:state file writeFileSync']],
    ['a copy assigned in a try', fn(`  let state;\n  try {\n    state = JSON.parse(readFileSync(file, "utf8"));\n  } catch {\n    state = {};\n  }\n${RUN}${WRITE}`), ['9:state file writeFileSync']],
    ['a copy reassigned from itself', fn(`  let state = readJson(file);\n${RUN}  state = { ...state, ran };\n  writeJson(file, state);\n`), ['5:state file writeJson']],
    ['an awaited request', 'async function update(file) {\n  const state = JSON.parse(await fs.readFile(file, "utf8"));\n  const reply = await fetch(URL);\n  await fs.writeFile(file, JSON.stringify({ ...state, reply }));\n}\n', ['4:state file fs.writeFile']],
    ['a path from a call', fn('  const state = readJson(statePath());\n  const ran = execFileSync("git", input);\n  writeJson(statePath(), { ...state, ran });\n'), ['4:state statePath() writeJson']],
    ['module level code', 'const state = readJson(FILE);\nconst ran = execSync("git status");\nwriteJson(FILE, { ...state, ran });\n', ['3:state FILE writeJson']],
    ['an arrow function', `const update = (file, input) => {\n${READ}${RUN}${WRITE}};\n`, HIT],
    ['a method', `class Store {\n  update(file, input) {\n${READ}${RUN}${WRITE}  }\n}\n`, ['5:state file writeFileSync']],
    ['a call through a helper of the file', `const run = input => spawnSync("gh", input);\nfunction ask(input) {\n  return run(input);\n}\n${fn(`${READ}  const ran = ask(input);\n${WRITE}`)}`, ['8:state file writeFileSync']],
    ['a write through a helper of the file', `function put(file, value) {\n  fs.writeFileSync(file, JSON.stringify(value));\n}\n${fn(`${READ}${RUN}  put(file, { ...state, ran });\n`)}`, ['7:state file put']],
    ['a call in a branch that goes on to the write', fn(`${READ}  let ran;\n  if (input) {\n    ran = spawnSync("gh", input);\n  }\n${WRITE}`), ['7:state file writeFileSync']],
    ['a lock around the write alone', fn(`${READ}${RUN}  withLock(file, () => {\n    writeFileSync(file, JSON.stringify({ ...state, ran }));\n  });\n`), ['5:state file writeFileSync']],
    ['a lock around the read alone', fn(`  let state;\n  withLock(file, () => {\n    state = readJson(file);\n  });\n${RUN}  writeJson(file, { ...state, ran });\n`), ['7:state file writeJson']],
    ['a function that only sounds like a lock', fn(`  unblock(file);\n${READ}${RUN}${WRITE}`), ['5:state file writeFileSync']],
];

for (const [name, content, expected] of refused) {
    test(`refused: ${name}`, () => assert.deepEqual(found(content), expected));
}

const allowed = [
    ['the file read again after the call', fn(`${READ}${RUN}  const now = readJson(file);\n  writeFileSync(file, JSON.stringify({ ...now, ran, was: input }));\n`)],
    ['the copy itself read again after the call', fn(`  let state = readJson(file);\n${RUN}  state = readJson(file);\n  writeJson(file, { ...state, ran });\n`)],
    ['the call before the read', fn(RUN + READ + WRITE)],
    ['the call after the write', fn(`${READ}  writeFileSync(file, JSON.stringify({ ...state, input }));\n${RUN}`)],
    ['no slow call', fn(`${READ}  writeFileSync(file, JSON.stringify({ ...state, input }));\n`)],
    ['another file written', fn(`${READ}${RUN}  writeFileSync(other, JSON.stringify({ ...state, ran }));\n`)],
    ['a write that does not use the old copy', fn(`${READ}${RUN}  if (state.on) writeFileSync(file, ran.stdout);\n`)],
    ['a key named like the old copy', fn(`${READ}${RUN}  writeFileSync(file, JSON.stringify({ state: ran.state }));\n`)],
    ['a file piped through the call', fn('  const text = readFileSync(file, "utf8");\n  const ran = spawnSync("rustfmt", [], { input: text });\n  writeFileSync(file, ran.stdout);\n')],
    ['a file restored unchanged after the call', fn('  const original = readFileSync(file, "utf8");\n  writeFileSync(file, input);\n  const ran = spawnSync("npm", ["test"]);\n  writeFileSync(file, original);\n')],
    ['an append', fn(`${READ}${RUN}  appendFileSync(file, state.name + ran.stdout);\n`)],
    ['a writer of the file that reads it again', `function saveMerged(file, extra) {\n  writeJson(file, { ...readJson(file), ...extra });\n}\n${fn(`${READ}${RUN}  saveMerged(file, { was: state.name, ran });\n`)}`],
    ['a lock held from the read to the write', fn(`  withLock(file, () => {\n${READ}${RUN}${WRITE}  });\n`)],
    ['a lock taken before the read', fn(`  const release = lockSync(file);\n${READ}${RUN}${WRITE}  release();\n`)],
    ['a function the file runs under a lock', `${fn(READ + RUN + WRITE)}withLock(FILE, () => update(FILE, input));\n`],
    ['a call in a branch that returns', fn(`${READ}  if (input) {\n    spawnSync("gh", input);\n    return;\n  }\n  writeFileSync(file, JSON.stringify({ ...state, input }));\n`)],
    ['a call in a return statement', fn(`${READ}  if (input) return spawnSync("gh", input);\n  writeFileSync(file, JSON.stringify({ ...state, input }));\n`)],
    ['a call in the other branch', fn(`${READ}  if (input) {\n    spawnSync("gh", input);\n  } else {\n    writeFileSync(file, JSON.stringify({ ...state, input }));\n  }\n`)],
    ['a call in another case', fn(`${READ}  switch (input) {\n    case 'run':\n      spawnSync("gh", input);\n      break;\n    default:\n      writeFileSync(file, JSON.stringify({ ...state, input }));\n  }\n`)],
    ['a call in another function', `function ask(input) {\n${RUN}  return ran;\n}\n${fn(`${READ}  writeFileSync(file, JSON.stringify({ ...state, input }));\n`)}`],
    ['the shape inside a comment', `/*\n${fn(READ + RUN + WRITE)}*/\n`],
    ['the shape inside a template', `const text = \`${fn(READ + RUN + WRITE)}\`;\n`],
];

for (const [name, content] of allowed) {
    test(`allowed: ${name}`, () => assert.deepEqual(found(content), []));
}

test('a branch that may return does not hide a call that goes on to the write', () => {
    const content = fn(`${READ}  let ran;\n  if (input) {\n    ran = spawnSync("gh", input);\n    if (ran.error) return;\n  }\n${WRITE}`);
    assert.deepEqual(found(content), ['8:state file writeFileSync']);
});

for (const relative of ['plugins/x/tests/links.mjs', 'plugins/x/core/links.test.mjs', 'vendor/x/links.js', 'plugins/x/src/links.rs', 'plugins/x/links.d.ts']) {
    test(`not judged: ${relative}`, () => assert.deepEqual(found(SLIP, null, at(relative)), []));
}

test('only what the edit adds is refused', () => {
    assert.deepEqual(found(SLIP, SLIP), []);
    assert.deepEqual(found(SLIP, FIXED), ['20:before file writeJsonAtomic']);
    assert.deepEqual(newViolations(FILE, null, ''), []);
});

test('the message names the write, the read and the call', () => {
    assert.equal(
        formatViolations(newViolations(FILE, null, SLIP)),
        '  line 20: `writeJsonAtomic(file, ..)` writes back `before`, read from `file` on line 15, before `ask(..)` blocked on line 18',
    );
});

test('hook: a Write that adds the slip is blocked and its fix passes', () => {
    const file = place(ROOT, 'plugins/hook-write/links.mjs');
    const blocked = writeHook(file, SLIP);
    assert.equal(blocked.status, 2);
    assert.match(blocked.stderr, /stale snapshot violation/);
    assert.match(blocked.stderr, /Enforcement: stale snapshot guard/);
    assert.match(blocked.stderr, /bypass-qol-arch-code/);
    assert.equal(writeHook(file, FIXED).status, 0);
});

test('hook: an Edit that turns the fix into the slip is blocked, and an unrelated one passes', () => {
    const file = place(ROOT, 'plugins/hook-edit/links.mjs', FIXED);
    assert.equal(editHook(file, 'stored[url]?.thing', 'before[url]?.thing').status, 2);
    const debt = place(ROOT, 'plugins/hook-debt/links.mjs', SLIP);
    assert.equal(editHook(debt, '120000', '60000').status, 0);
});

test('hook: the bypass marker lets one edit through and then locks again', () => {
    const root = workspace();
    const file = place(root, 'plugins/bypass/links.mjs');
    const marker = place(root, '.claude/bypass-qol-arch-code', '');
    assert.equal(writeHook(file, SLIP).status, 0);
    assert.equal(fs.existsSync(marker), false);
    assert.equal(writeHook(file, SLIP).status, 2);
});

test('hook: the ignored result guard before it still fires', () => {
    const result = writeHook(at('plugins/order/run.mjs'), `${SLIP}\nasync function all(items) {\n  const one = await send(items[0]);\n  for (const item of items) await send(item);\n  return items.length;\n}\n`);
    assert.equal(result.status, 2);
    assert.match(result.stderr, /ignored result violation/);
    assert.doesNotMatch(result.stderr, /stale snapshot violation/);
});

test('outside a qol repository qac lint reports the slip and the edit hook stays silent', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'other-'));
    fs.mkdirSync(path.join(root, '.git'));
    const file = place(root, 'core/links.mjs');
    assert.equal(writeHook(file, SLIP).status, 0);
    const messages = lintFile(file, SLIP, null);
    assert.equal(messages.length, 1);
    assert.match(messages[0], /stale snapshot violation/);
    assert.deepEqual(lintFile(file, SLIP, SLIP), []);
    assert.deepEqual(lintFile(file, FIXED, null), []);
});

test('lint: qac lint reports the slip once in a qol repository', () => {
    const messages = lintFile(FILE, SLIP, null);
    assert.equal(messages.length, 1);
    assert.match(messages[0], /stale snapshot violation/);
    assert.deepEqual(lintFile(FILE, SLIP, SLIP), []);
});
