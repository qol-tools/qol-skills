'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { lintFile } = require('../bin/check-qol-arch-code.cjs');
const { newViolations, formatViolations } = require('../bin/qol-restore-caller-guard.cjs');
const { workspace, place, writeHook } = require('./added-guard-harness.cjs');

const FIXTURES = path.join(__dirname, 'fixtures', 'restore-caller');
const LIB = 'libs/host-session/src/lib.rs';

function judge(content, others = {}, relative = LIB, baseline = null) {
    const root = workspace(others);
    const file = place(root, relative, content);
    return newViolations(file, baseline, content).map(violation => `${violation.line}:${violation.key}`);
}

const OTHER = 'apps/tray/src/off.rs';
const uncalled = name => `pub struct Store;\nimpl Store {\n    pub fn ${name}(&self) {}\n}\n`;

const refused = [
    ['a restore fn no code calls', 'pub fn restore_icons() {}\n', {}, ['1:uncalled:restore_icons']],
    ['a release fn only its own test module calls', 'pub fn release_lock() {}\n#[cfg(test)]\nmod tests {\n    #[test]\n    fn releases() {\n        super::release_lock();\n    }\n}\n', {}, ['1:uncalled:release_lock']],
    ['a method only a tests/ file of another crate calls', uncalled('revert_theme'), { 'libs/host-session/tests/store.rs': 'fn t() { Store.revert_theme(); }\n' }, ['3:uncalled:revert_theme']],
    ['a method only a tests.rs module calls', uncalled('undo_remap'), { 'apps/tray/src/tests.rs': 'fn t() { Store.undo_remap(); }\n' }, ['3:uncalled:undo_remap']],
    ['a fn only a #[test] fn of another file calls', 'pub fn rollback_config() {}\n', { [OTHER]: '#[test]\nfn rolls_back() {\n    rollback_config();\n}\n' }, ['1:uncalled:rollback_config']],
    ['a fn only a #[cfg(test)] item of another file calls', 'pub fn unwind_grab() {}\n', { [OTHER]: '#[cfg(test)]\nfn helper() {\n    unwind_grab();\n}\n' }, ['1:uncalled:unwind_grab']],
    ['a fn another file names only in a comment', 'pub fn restore_cursor() {}\n', { [OTHER]: '// restore_cursor() runs on exit\nfn run() {}\n' }, ['1:uncalled:restore_cursor']],
    ['a fn another file names only in a string', 'pub fn restore_cursor() {}\n', { [OTHER]: 'const NOTE: &str = "restore_cursor";\n' }, ['1:uncalled:restore_cursor']],
    ['a fn another file only imports', 'pub fn restore_cursor() {}\n', { [OTHER]: 'use qol_host_session::{restore_cursor, Store};\nfn run() {}\n' }, ['1:uncalled:restore_cursor']],
    ['a fn only a vendored crate calls', 'pub fn restore_cursor() {}\n', { 'vendor/gpui/src/lib.rs': 'fn run() { restore_cursor(); }\n' }, ['1:uncalled:restore_cursor']],
    ['a fn only a build output calls', 'pub fn restore_cursor() {}\n', { 'target/debug/build/out.rs': 'fn run() { restore_cursor(); }\n' }, ['1:uncalled:restore_cursor']],
    ['a fn only a nested repository calls', 'pub fn restore_cursor() {}\n', { 'nested/.git/HEAD': 'ref\n', 'nested/src/lib.rs': 'fn run() { restore_cursor(); }\n' }, ['1:uncalled:restore_cursor']],
    ['a bare verb name', uncalled('restore'), {}, ['3:uncalled:restore']],
    ['a pub(crate) fn', 'pub(crate) fn release_grab() {}\n', {}, ['1:uncalled:release_grab']],
    ['a pub async fn', 'pub async fn undo_move() {}\n', {}, ['1:uncalled:undo_move']],
    ['a pub const unsafe fn', 'pub const unsafe fn revert_mode() {}\n', {}, ['1:uncalled:revert_mode']],
    ['two uncalled fns', 'pub fn restore_a() {}\npub fn release_b() {}\n', {}, ['1:uncalled:restore_a', '2:uncalled:release_b']],
];

const allowed = [
    ['a method another production file calls', uncalled('release_residency'), { [OTHER]: 'fn off(store: &Store) {\n    store.release_residency();\n}\n' }],
    ['a generic method called with a turbofish', 'pub fn release_residency<M>() {}\n', { [OTHER]: 'fn off() {\n    store.release_residency::<Mutation>("tray");\n}\n' }],
    ['a fn the same file calls in production code', 'pub fn restore_icons() {}\npub fn shutdown() {\n    restore_icons();\n}\n', {}],
    ['a fn passed as a value', uncalled('restore_one'), { [OTHER]: 'fn all(items: &[Store]) {\n    items.iter().for_each(Store::restore_one);\n}\n' }],
    ['a fn a macro body calls', 'pub fn restore_cursor() {}\n', { [OTHER]: 'macro_rules! on_exit {\n    () => { restore_cursor() };\n}\n' }],
    ['a private fn', 'fn restore_icons() {}\n', {}],
    ['a name that only starts with a verb', 'pub fn releases_x() {}\npub fn restorer() {}\npub fn undone() {}\n', {}],
    ['a name with the verb in the middle', 'pub fn pre_restore() {}\npub fn auto_release() {}\n', {}],
    ['a restore fn inside test code', '#[cfg(test)]\nmod tests {\n    pub fn restore_fixture() {}\n}\n', {}],
    ['a restore fn in a comment', '// pub fn restore_icons() {}\nfn run() {}\n', {}],
    ['a trait method declaration', 'pub trait HostMutation {\n    fn restore(snapshot: Self::Snapshot) -> Result<()>;\n}\n', {}],
];

for (const [name, content, others, expected] of refused) {
    test(`refused: ${name}`, () => assert.deepEqual(judge(content, others), expected));
}

for (const [name, content, others] of allowed) {
    test(`allowed: ${name}`, () => assert.deepEqual(judge(content, others), []));
}

const notJudged = [
    ['a tests/ folder', 'libs/host-session/tests/store.rs'],
    ['a tests.rs module', 'libs/host-session/src/tests.rs'],
    ['an examples/ folder', 'libs/host-session/examples/demo.rs'],
    ['vendor/', 'vendor/gpui/src/lib.rs'],
    ['a non-Rust file', 'libs/host-session/src/lib.txt'],
];

for (const [name, relative] of notJudged) {
    test(`not judged: ${name}`, () => assert.deepEqual(judge('pub fn restore_icons() {}\n', {}, relative), []));
}

test('not judged: a file outside any repository', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qac-restore-norepo-'));
    const file = path.join(dir, 'lib.rs');
    fs.writeFileSync(file, 'pub fn restore_icons() {}\n');
    assert.deepEqual(newViolations(file, null, 'pub fn restore_icons() {}\n'), []);
});

test('only what the change adds is judged against a baseline', () => {
    const before = 'pub fn restore_icons() {}\n';
    assert.deepEqual(judge(before, {}, LIB, before), []);
    assert.deepEqual(judge(`${before}pub fn release_grab() {}\n`, {}, LIB, before), ['2:uncalled:release_grab']);
});

test('a change that removes the last caller in the same file is judged', () => {
    const before = 'pub fn restore_icons() {}\npub fn shutdown() {\n    restore_icons();\n}\n';
    assert.deepEqual(judge('pub fn restore_icons() {}\npub fn shutdown() {}\n', {}, LIB, before), ['1:uncalled:restore_icons']);
});

test('fixture: the incident shape is refused and wiring the off path passes', () => {
    const slip = workspace();
    fs.cpSync(path.join(FIXTURES, 'slip'), slip, { recursive: true });
    const slipFile = path.join(slip, LIB);
    assert.deepEqual(newViolations(slipFile, null, fs.readFileSync(slipFile, 'utf8')).map(v => `${v.line}:${v.key}`), ['8:uncalled:release_residency']);
    const fixed = workspace();
    fs.cpSync(path.join(FIXTURES, 'fixed'), fixed, { recursive: true });
    const fixedFile = path.join(fixed, LIB);
    assert.deepEqual(newViolations(fixedFile, null, fs.readFileSync(fixedFile, 'utf8')), []);
});

test('the message names the function and why it matters', () => {
    const root = workspace();
    const file = place(root, LIB, 'pub fn release_residency() {}\n');
    const text = formatViolations(newViolations(file, null, 'pub fn release_residency() {}\n'));
    assert.match(text, /line 1: pub fn release_residency restores state, but no production code in the workspace calls it/);
});

test('lint: qac lint reports an uncalled restore fn with the guard reference', () => {
    const root = workspace();
    const content = 'pub fn release_residency() {}\n';
    const file = place(root, LIB, content);
    const messages = lintFile(file, content, null);
    assert.equal(messages.length, 1);
    assert.match(messages[0], /uncalled restore violation/);
    assert.match(messages[0], /"Enforcement: uncalled restore guard"/);
    assert.deepEqual(lintFile(file, content, content), []);
});

test('hook: an edit that adds an uncalled restore fn is not blocked, since its caller may come next', () => {
    const root = workspace();
    const file = place(root, LIB, 'fn run() {}\n');
    assert.equal(writeHook(file, 'pub fn release_residency() {}\n').status, 0);
});

test('hook: an earlier guard in the sequence still blocks', () => {
    const root = workspace();
    const file = place(root, 'apps/tray/src/fixes/mod.rs', 'fn run() {}\n');
    const blocked = writeHook(file, 'fn heal_icons() {}\npub fn restore_icons() {}\n');
    assert.equal(blocked.status, 2);
    assert.match(blocked.stderr, /heal violation/);
});
