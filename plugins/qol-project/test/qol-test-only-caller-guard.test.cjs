'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { lintFile } = require('../bin/check-qol-arch-code.cjs');
const { newViolations, formatViolations } = require('../bin/qol-test-only-caller-guard.cjs');
const { workspace, place, writeHook } = require('./added-guard-harness.cjs');

const FIXTURES = path.join(__dirname, 'fixtures', 'test-only-caller');
const LIB = 'libs/host-session/src/lib.rs';

function judge(content, others = {}, relative = LIB, baseline = null) {
    const root = workspace(others);
    const file = place(root, relative, content);
    return newViolations(file, baseline, content).map(violation => `${violation.line}:${violation.key}`);
}

const OTHER = 'apps/tray/src/off.rs';
const manifest = (dir, name, tables = '') => ({ [`${dir}/Cargo.toml`]: `[package]\nname = "${name}"\n${tables}` });
const KEYMAP = 'pub struct Keymap;\nimpl Keymap {\n    pub fn defaults() -> Self {\n        Self\n    }\n}\n';
const DEFAULTS = ['3:uncalled:Keymap::defaults'];
const uncalled = name => `pub struct Store;\nimpl Store {\n    pub fn ${name}(&self) {}\n}\n`;

const refused = [
    ['a restore fn no code calls', 'pub fn restore_icons() {}\n', {}, ['1:uncalled:restore_icons']],
    ['a release fn only its own test module calls', 'pub fn release_lock() {}\n#[cfg(test)]\nmod tests {\n    #[test]\n    fn releases() {\n        super::release_lock();\n    }\n}\n', {}, ['1:uncalled:release_lock']],
    ['a method only a tests/ file of another crate calls', uncalled('revert_theme'), { 'libs/host-session/tests/store.rs': 'fn t() { Store.revert_theme(); }\n' }, ['3:uncalled:Store::revert_theme']],
    ['a method only a tests.rs module calls', uncalled('undo_remap'), { 'apps/tray/src/tests.rs': 'fn t() { Store.undo_remap(); }\n' }, ['3:uncalled:Store::undo_remap']],
    ['a fn only a #[test] fn of another file calls', 'pub fn rollback_config() {}\n', { [OTHER]: '#[test]\nfn rolls_back() {\n    rollback_config();\n}\n' }, ['1:uncalled:rollback_config']],
    ['a fn only a #[cfg(test)] item of another file calls', 'pub fn unwind_grab() {}\n', { [OTHER]: '#[cfg(test)]\nfn helper() {\n    unwind_grab();\n}\n' }, ['1:uncalled:unwind_grab']],
    ['a fn another file names only in a comment', 'pub fn restore_cursor() {}\n', { [OTHER]: '// restore_cursor() runs on exit\nfn run() {}\n' }, ['1:uncalled:restore_cursor']],
    ['a fn another file names only in a string', 'pub fn restore_cursor() {}\n', { [OTHER]: 'const NOTE: &str = "restore_cursor";\n' }, ['1:uncalled:restore_cursor']],
    ['a fn another file only imports', 'pub fn restore_cursor() {}\n', { [OTHER]: 'use qol_host_session::{restore_cursor, Store};\nfn run() {}\n' }, ['1:uncalled:restore_cursor']],
    ['a fn a vendored crate with no dependency on the repository names', uncalled('restore_one'), { ...manifest('vendor/other', 'other'), 'vendor/other/src/lib.rs': 'fn run(x: X) { x.restore_one(); }\n' }, ['3:uncalled:Store::restore_one']],
    ['a fn only a build output calls', 'pub fn restore_cursor() {}\n', { 'target/debug/build/out.rs': 'fn run() { restore_cursor(); }\n' }, ['1:uncalled:restore_cursor']],
    ['a fn only a nested repository calls', 'pub fn restore_cursor() {}\n', { 'nested/.git/HEAD': 'ref\n', 'nested/src/lib.rs': 'fn run() { restore_cursor(); }\n' }, ['1:uncalled:restore_cursor']],
    ['a bare verb name', uncalled('restore'), {}, ['3:uncalled:Store::restore']],
    ['a pub(crate) fn', 'pub(crate) fn release_grab() {}\n', {}, ['1:uncalled:release_grab']],
    ['a pub async fn', 'pub async fn undo_move() {}\n', {}, ['1:uncalled:undo_move']],
    ['a pub const unsafe fn', 'pub const unsafe fn revert_mode() {}\n', {}, ['1:uncalled:revert_mode']],
    ['a constructor only tests call', `${KEYMAP}#[cfg(test)]\nmod tests {\n    fn t() {\n        Keymap::defaults();\n    }\n}\n`, {}, DEFAULTS],
    ['a constructor whose name is a local elsewhere', KEYMAP, { [OTHER]: 'fn run() {\n    let defaults = 1;\n    take(defaults);\n}\n' }, DEFAULTS],
    ['a constructor whose name is a method elsewhere', KEYMAP, { [OTHER]: 'fn run(x: X) {\n    x.defaults();\n}\n' }, DEFAULTS],
    ['a constructor whose name another type has', KEYMAP, { [OTHER]: 'fn run() {\n    Settings::defaults();\n}\n' }, DEFAULTS],
    ['a constructor whose name is Self::name of another type', KEYMAP, { [OTHER]: 'impl Settings {\n    fn a() {\n        Self::defaults();\n    }\n}\n' }, DEFAULTS],
    ['a constructor whose name is a module in a path', KEYMAP, { [OTHER]: 'fn run() {\n    launch::defaults::resolve();\n}\n' }, DEFAULTS],
    ['a method whose name is a field elsewhere', uncalled('width'), { [OTHER]: 'fn run(x: X) -> u8 {\n    x.width + X { width: 1 }.width\n}\n' }, ['3:uncalled:Store::width']],
    ['a free fn whose name is an unimported local elsewhere', 'pub fn always() {}\n', { [OTHER]: 'fn run(always: bool) {\n    take(always);\n}\n' }, ['1:uncalled:always']],
    ['a free fn whose name is in an inline attribute', 'pub fn always() {}\n', { [OTHER]: 'use a::*;\n#[inline(always)]\nfn run() {}\n' }, ['1:uncalled:always']],
    ['a free fn whose name is a method of a type elsewhere', 'pub fn always() {}\n', { [OTHER]: 'fn run(x: X) {\n    x.always();\n    X::always();\n}\n' }, ['1:uncalled:always']],
    ['a fn only a testing module calls', 'pub fn boot() {}\n', { 'apps/tray/src/testing.rs': 'fn run() {\n    host::boot();\n}\n' }, ['1:uncalled:boot']],
    ['a fn only a dev-dependency crate calls', 'pub fn boot() {}\n', { ...manifest('libs/sim', 'sim'), ...manifest('apps/tray', 'tray', '[dev-dependencies]\nsim = { path = "../../libs/sim" }\n'), 'libs/sim/src/lib.rs': 'fn run() {\n    host::boot();\n}\n' }, ['1:uncalled:boot']],
    ['two uncalled fns', 'pub fn restore_a() {}\npub fn release_b() {}\n', {}, ['1:uncalled:restore_a', '2:uncalled:release_b']],
];

const allowed = [
    ['a method another production file calls', uncalled('release_residency'), { [OTHER]: 'fn off(store: &Store) {\n    store.release_residency();\n}\n' }],
    ['a generic method called with a turbofish', 'impl Store {\n    pub fn release_residency<M>(&self) {}\n}\n', { [OTHER]: 'fn off() {\n    store.release_residency::<Mutation>("tray");\n}\n' }],
    ['a fn the same file calls in production code', 'pub fn restore_icons() {}\nfn shutdown() {\n    restore_icons();\n}\n', {}],
    ['a fn passed as a value', uncalled('restore_one'), { [OTHER]: 'fn all(items: &[Store]) {\n    items.iter().for_each(Store::restore_one);\n}\n' }],
    ['a fn a macro body calls', 'pub fn restore_cursor() {}\n', { [OTHER]: 'macro_rules! on_exit {\n    () => { restore_cursor() };\n}\n' }],
    ['a constructor another file calls', KEYMAP, { [OTHER]: 'fn run() {\n    gpui::Keymap::defaults();\n}\n' }],
    ['a constructor called with type arguments', KEYMAP, { [OTHER]: 'fn run() {\n    Keymap::<Action, Vec<u8>>::defaults();\n}\n' }],
    ['a constructor called on a qualified type', KEYMAP, { [OTHER]: 'fn run() {\n    <Keymap<u8>>::defaults();\n}\n' }],
    ['a constructor called through Self', `${KEYMAP}impl Default for Keymap {\n    fn default() -> Self {\n        Self::defaults()\n    }\n}\n`, {}],
    ['a constructor called through a type alias', KEYMAP, { [OTHER]: 'type Keys = gpui::Keymap;\nfn run() {\n    Keys::defaults();\n}\n' }],
    ['a constructor called through a renamed import', KEYMAP, { [OTHER]: 'use gpui::Keymap as Keys;\nfn run() {\n    Keys::defaults();\n}\n' }],
    ['a constructor a macro calls on its type argument', KEYMAP, { [OTHER]: 'macro_rules! make {\n    ($t:ty) => { $t::defaults() };\n}\n' }],
    ['a constructor defined for a macro argument', 'macro_rules! id {\n    ($t:ident) => {\n        impl $t {\n            pub fn from_random() {}\n        }\n    };\n}\n', { [OTHER]: 'fn run() {\n    Nonce::from_random();\n}\n' }],
    ['a method called after a pub use', 'pub(super) use state::Store;\n\nimpl Store {\n    pub fn watch(&self) {}\n}\n', { [OTHER]: 'fn run(x: X) {\n    x.watch();\n}\n' }],
    ['a generic method with a lifetime receiver', 'impl Store {\n    pub fn view<F: Fn() -> u8>(&\'a mut self) {}\n}\n', { [OTHER]: 'fn run(x: X) {\n    x.view();\n}\n' }],
    ['a free fn called after an import', 'pub fn always() {}\n', { [OTHER]: 'use gpui::keymap::always;\nfn run() {\n    bind(always);\n}\n' }],
    ['a free fn called after a glob import', 'pub fn always() {}\n', { [OTHER]: 'use gpui::keymap::*;\nfn run() {\n    always();\n}\n' }],
    ['a free fn imported under another name', 'pub fn always() {}\n', { [OTHER]: 'use gpui::always as yes;\nfn run() {\n    yes();\n}\n' }],
    ['a free fn called by module path', 'pub fn always() {}\n', { [OTHER]: 'fn run() {\n    $crate::keymap::always();\n}\n' }],
    ['a free fn a serde attribute names', 'pub fn enabled() -> bool {\n    true\n}\n', { [OTHER]: 'struct A {\n    #[serde(default = "config::enabled")]\n    on: bool,\n}\n' }],
    ['a constructor a serde attribute names', KEYMAP, { [OTHER]: 'struct A {\n    #[serde(default = "Keymap::defaults")]\n    on: Keymap,\n}\n' }],
    ['a fn a vendored crate that depends on the repository calls', 'pub fn pace() {}\n', { ...manifest('libs/host-session', 'host'), ...manifest('vendor/gpui', 'gpui', '[target.\'cfg(unix)\'.dependencies.host]\npath = "../../libs/host-session"\n'), 'vendor/gpui/src/lib.rs': 'fn run() {\n    host::pace();\n}\n' }],
    ['a fn a crate that is both a dependency and a dev-dependency calls', 'pub fn boot() {}\n', { ...manifest('libs/sim', 'sim'), ...manifest('apps/tray', 'tray', '[dependencies]\nsim = "1"\n'), ...manifest('apps/cli', 'cli', '[dev-dependencies]\nsim = "1"\n'), 'libs/sim/src/lib.rs': 'fn run() {\n    host::boot();\n}\n' }],
    ['a crate others take only as a dev-dependency', 'pub fn window() {}\n', { ...manifest('libs/host-session', 'host'), ...manifest('apps/tray', 'tray', '[dev-dependencies]\nhost = "1"\n') }],
    ['a fn the linker exports', '#[no_mangle]\npub extern "C" fn entry() {}\n', {}],
    ['a fn a framework attribute registers', '#[tauri::command]\npub fn entry() {}\n', {}],
    ['a fn offered to tests by its cfg', '#[cfg(any(test, feature = "sandbox"))]\npub fn entry() {}\n', {}],
    ['a private fn', 'fn restore_icons() {}\n', {}],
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
    ['a testing module', 'libs/host-session/src/testing.rs'],
    ['a test_ helper file', 'libs/host-session/src/test_signer.rs'],
    ['vendor/', 'vendor/gpui/src/lib.rs'],
    ['a non-Rust file', 'libs/host-session/src/lib.txt'],
];

for (const [name, relative] of notJudged) {
    test(`not judged: ${name}`, () => assert.deepEqual(judge('pub fn restore_icons() {}\n', {}, relative), []));
}

test('not judged: a file outside any repository', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qac-caller-norepo-'));
    const file = path.join(dir, 'lib.rs');
    fs.writeFileSync(file, 'pub fn restore_icons() {}\n');
    assert.deepEqual(newViolations(file, null, 'pub fn restore_icons() {}\n'), []);
});

test('refused: a fn whose attributes are all inert', () => {
    assert.deepEqual(judge('#[must_use]\n#[cfg(unix)]\n#[inline]\npub fn entry() {}\n'), ['4:uncalled:entry']);
});

test('an unreadable manifest leaves the judgement standing', () => {
    assert.deepEqual(judge('pub fn boot() {}\n', { 'libs/host-session/Cargo.toml': '[package\n' }), ['1:uncalled:boot']);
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

const incidents = [
    ['a restore method', 'restore', LIB, ['8:uncalled:SessionStore::release_residency']],
    ['a keymap constructor and predicate', 'keymap', 'libs/gpui/src/keymap/mod.rs', ['8:uncalled:always', '17:uncalled:Keymap::defaults']],
];

for (const [name, folder, relative, expected] of incidents) {
    const found = shape => {
        const root = workspace();
        fs.cpSync(path.join(FIXTURES, folder, shape), root, { recursive: true });
        const file = path.join(root, relative);
        return newViolations(file, null, fs.readFileSync(file, 'utf8')).map(v => `${v.line}:${v.key}`);
    };
    test(`fixture: ${name} from an incident is refused and the fixed code passes`, () => {
        assert.deepEqual(found('slip'), expected);
        assert.deepEqual(found('fixed'), []);
    });
}

test('the message names the function and why it matters', () => {
    const root = workspace();
    const file = place(root, LIB, 'pub fn release_residency() {}\n');
    const text = formatViolations(newViolations(file, null, 'pub fn release_residency() {}\n'));
    assert.match(text, /line 1: pub fn release_residency has no caller in production code; only tests call it, or nothing does/);
});

test('lint: qac lint reports a test-only fn with the guard reference', () => {
    const root = workspace();
    const content = 'pub fn release_residency() {}\n';
    const file = place(root, LIB, content);
    const messages = lintFile(file, content, null);
    assert.equal(messages.length, 1);
    assert.match(messages[0], /test-only caller violation/);
    assert.match(messages[0], /"Enforcement: test-only caller guard"/);
    assert.deepEqual(lintFile(file, content, content), []);
});

test('hook: an edit that adds an uncalled fn is not blocked, since its caller may come next', () => {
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
