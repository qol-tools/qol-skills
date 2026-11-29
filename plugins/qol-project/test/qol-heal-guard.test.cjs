'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const { lintFile } = require('../bin/check-qol-arch-code.cjs');
const { newViolations, formatViolations } = require('../bin/qol-heal-guard.cjs');
const { workspace, place, writeHook, editHook } = require('./added-guard-harness.cjs');

const ROOT = workspace();
const at = relative => path.join(ROOT, relative);
const FILE = at('apps/tray/src/fixes/mod.rs');

const found = (content, baseline = null, file = FILE) =>
    newViolations(file, baseline, content).map(violation => `${violation.line}:${violation.key}`);

const CONFORMANCE = '\n#[cfg(test)]\nmod tests {\n    #[test]\n    fn conforms() {\n        heal::conformance(&super::Icons);\n    }\n}\n';
const IMPL = 'pub struct Icons;\nimpl Heal for Icons {\n    fn run(&self) {}\n}\n';

const refused = [
    ['a fn heal_ helper', 'fn heal_icons() -> bool {\n    true\n}\n', ['1:fn:heal_icons']],
    ['a fn repair_ helper', 'fn repair_autostart() {}\n', ['1:fn:repair_autostart']],
    ['a pub(super) heal', 'pub(super) fn heal_stuck_keys(keys: &[u16]) {}\n', ['1:fn:heal_stuck_keys']],
    ['an async heal', 'async fn heal_stale_pipewire_transport() -> Result<()> {\n    Ok(())\n}\n', ['1:fn:heal_stale_pipewire_transport']],
    ['a method heal', 'impl Fixer {\n    fn repair_state(&self) {}\n}\n', ['2:fn:repair_state']],
    ['two heals', 'fn heal_a() {}\nfn repair_b() {}\n', ['1:fn:heal_a', '2:fn:repair_b']],
    ['a heal beside an unrelated trait impl', 'impl Display for Icons {}\nfn heal_icons() {}\n', ['2:fn:heal_icons']],
    ['an impl without a conformance call', IMPL, ['2:impl:Icons']],
    ['an impl through the crate path', 'impl qol_host_fixes::heal::Heal for Icons {}\n', ['1:impl:Icons']],
    ['a generic impl', 'impl<T: Probe> Heal for Fix<T> {}\n', ['1:impl:Fix']],
    ['a conformance call outside any test', `${IMPL}fn check() {\n    heal::conformance(&Icons);\n}\n`, ['2:impl:Icons']],
    ['a conformance word only in a comment', `${IMPL}// heal::conformance(&Icons);\n`, ['2:impl:Icons']],
    ['thread::sleep in a Heal file', `${IMPL}fn wait() {\n    std::thread::sleep(Duration::from_secs(1));\n}\n${CONFORMANCE}`, ['6:delay:std::thread::sleep(']],
    ['tokio sleep in a Heal file', `${IMPL}async fn wait() {\n    tokio::time::sleep(DELAY).await;\n}\n${CONFORMANCE}`, ['6:delay:tokio::time::sleep(']],
    ['an executor timer in a Heal file', `${IMPL}async fn wait(cx: &AsyncApp) {\n    cx.background_executor().timer(DELAY).await;\n}\n${CONFORMANCE}`, ['6:delay:.timer(']],
    ['Timer::after in a Heal file', `${IMPL}async fn wait() {\n    Timer::after(DELAY).await;\n}\n${CONFORMANCE}`, ['6:delay:Timer::after(']],
    ['an interval in a Heal file', `${IMPL}async fn wait() {\n    let mut tick = interval(DELAY);\n}\n${CONFORMANCE}`, ['6:delay:interval(']],
    ['a bare sleep import in a Heal file', `${IMPL}fn wait() {\n    sleep(DELAY);\n}\n${CONFORMANCE}`, ['6:delay:sleep(']],
    ['an impl and a sleep, both missing the test', `${IMPL}fn wait() {\n    thread::sleep(DELAY);\n}\n`, ['2:impl:Icons', '6:delay:thread::sleep(']],
];

const allowed = [
    ['an impl with its conformance test', `${IMPL}${CONFORMANCE}`],
    ['an impl with a conformance test through the module path', `${IMPL}#[cfg(test)]\nmod tests {\n    #[test]\n    fn conforms() {\n        qol_host_fixes::heal::conformance(&Icons);\n    }\n}\n`],
    ['a heal_ helper in a file that implements Heal', `${IMPL}fn heal_helper() {}\n${CONFORMANCE}`],
    ['a repair_ helper in a file that implements Heal', `${IMPL}fn repair_helper() {}\n${CONFORMANCE}`],
    ['the file that declares the trait', 'pub trait Heal {\n    fn run(&self);\n}\nfn heal_all() {}\nfn wait() {\n    thread::sleep(DELAY);\n}\n'],
    ['a plain heal name', 'fn heal() {}\nfn repair() {}\n'],
    ['a name that only contains heal', 'fn reheal_icons() {}\nfn healthy() {}\nfn unrepair_x() {}\n'],
    ['a call, not a definition', 'fn run() {\n    heal_icons();\n    repair_autostart();\n}\n'],
    ['a comment', '// fn heal_icons() {}\n/// fn repair_x\nfn run() {}\n'],
    ['a string', 'const NAME: &str = "fn heal_icons";\n'],
    ['a heal inside test code', '#[cfg(test)]\nmod tests {\n    fn heal_fixture() {}\n}\n'],
    ['a #[test] fn', '#[test]\nfn repair_works() {}\n'],
    ['a sleep in a file without impl Heal', 'fn wait() {\n    thread::sleep(DELAY);\n}\n'],
    ['a sleep in test code of a Heal file', `${IMPL}${CONFORMANCE.replace('heal::conformance(&super::Icons);', 'heal::conformance(&super::Icons);\n        std::thread::sleep(DELAY);')}`],
    ['a method named sleep', `${IMPL}fn wait(pet: &Pet) {\n    pet.sleep();\n}\n${CONFORMANCE}`],
    ['a fn named sleep', `${IMPL}fn sleep() {}\n${CONFORMANCE}`],
    ['an impl of another trait', 'impl Healthy for Icons {}\nimpl Drop for Icons {}\n'],
    ['text only', 'pub fn name() -> &\'static str {\n    "heal"\n}\n'],
];

for (const [name, content, expected] of refused) {
    test(`refused: ${name}`, () => assert.deepEqual(found(content), expected));
}

for (const [name, content] of allowed) {
    test(`allowed: ${name}`, () => assert.deepEqual(found(content), []));
}

const files = [
    ['a tests/ folder', 'libs/host-fixes/tests/heal.rs'],
    ['a tests.rs module', 'apps/tray/src/fixes/tests.rs'],
    ['vendor/', 'vendor/gpui/src/fix.rs'],
    ['a non-Rust file', 'apps/tray/src/fixes/mod.txt'],
];

for (const [name, relative] of files) {
    test(`not judged: ${name}`, () => assert.deepEqual(found('fn heal_icons() {}\nimpl Heal for A {}\n', null, at(relative)), []));
}

test('only heals the edit adds are judged', () => {
    const before = 'fn heal_icons() {}\n';
    assert.deepEqual(found(before, before), []);
    assert.deepEqual(found(`// moved\n${before}`, before), []);
    assert.deepEqual(found(`fn tidy() {}\n\n${before}`, before), []);
    assert.deepEqual(found(`${before}fn repair_keys() {}\n`, before), ['2:fn:repair_keys']);
    assert.deepEqual(found(`${before}fn heal_icons_again() {}\n`, before), ['2:fn:heal_icons_again']);
    assert.deepEqual(found('fn other() {}\n', before), []);
});

test('an impl that already lacked its test is not new, one the edit adds is', () => {
    assert.deepEqual(found(IMPL, IMPL), []);
    assert.deepEqual(found(`${IMPL}impl Heal for Keys {}\n`, IMPL), ['5:impl:Keys']);
    assert.deepEqual(found(IMPL, `${IMPL}${CONFORMANCE}`), ['2:impl:Icons']);
    assert.deepEqual(found(`${IMPL}${CONFORMANCE}`, IMPL), []);
});

test('a sleep added to a Heal file is new even when the file was already judged', () => {
    const base = `${IMPL}${CONFORMANCE}`;
    assert.deepEqual(found(base, base), []);
    assert.deepEqual(found(`${base}fn wait() {\n    thread::sleep(DELAY);\n}\n`, base), ['14:delay:thread::sleep(']);
});

test('the message names the Heal contract and the line', () => {
    const text = formatViolations(newViolations(FILE, null, 'fn heal_icons() {}\n'));
    assert.match(text, /line 1: fn heal_icons is a hand-rolled heal/);
    assert.match(text, /qol_host_fixes::heal::Heal/);
    assert.match(formatViolations(newViolations(FILE, null, `${IMPL}`)), /no heal::conformance/);
    assert.match(formatViolations(newViolations(FILE, null, `${IMPL}fn w() { thread::sleep(D); }\n${CONFORMANCE}`)), /starts from an event/);
});

test('hook: a Write that adds a heal is blocked, an Edit that gives it the contract passes', () => {
    const file = place(ROOT, 'apps/tray/src/hook/mod.rs', 'fn run() {}\n');
    const blocked = writeHook(file, 'fn heal_icons() {}\n');
    assert.equal(blocked.status, 2);
    assert.match(blocked.stderr, /heal violation/);
    assert.match(blocked.stderr, /line 1: fn heal_icons is a hand-rolled heal/);
    assert.match(blocked.stderr, /"Enforcement: heal guard"/);
    assert.equal(writeHook(file, `${IMPL}${CONFORMANCE}`).status, 0);
    fs.writeFileSync(file, 'fn run() {}\n');
    assert.equal(editHook(file, 'fn run() {}', 'fn run() {}\nfn repair_keys() {}').status, 2);
});

test('hook: an unrelated edit to a file that already holds a heal passes', () => {
    const file = place(ROOT, 'apps/tray/src/hook/old.rs', 'fn heal_icons() {}\nfn other() {}\n');
    assert.equal(editHook(file, 'fn other() {}', 'fn other() {\n    let _ = 1;\n}').status, 0);
});

test('lint: judged against the base, a heal the change did not add is not reported', () => {
    const file = place(ROOT, 'apps/tray/src/hook/lint.rs');
    const content = 'fn heal_icons() {}\n';
    assert.equal(lintFile(file, content, null).length, 1);
    assert.equal(lintFile(file, content, content).length, 0);
    assert.equal(lintFile(file, `${content}fn heal_keys() {}\n`, content).length, 1);
});
