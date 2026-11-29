'use strict';

const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');

const { lintFile } = require('../bin/check-qol-arch-code.cjs');
const { loadEntryOwners, ownerViolations, newViolations, formatViolations } = require('../bin/qol-owner-guard.cjs');
const { workspace, place, writeHook, editHook } = require('./added-guard-harness.cjs');

const REFRESH = {
    owner: ['vendor/gpui/', 'libs/windowing/src/display/', 'plugins/monitor/', 'libs/frame-pacing/'],
    use: "qol_frame_pacing, which paces a window at its monitor's refresh rate, or the display data of libs/windowing/src/display (refresh_hz)",
    scope: 'production',
    paths: ['mode_refresh_rate', 'mode_frame_period', 'dmDisplayFrequency', 'CGDisplayModeGetRefreshRate', 'vrefresh'],
    allow: [{ path: 'plugins/demo/src/legacy.rs', text: 'vrefresh', why: 'prints the kernel field name' }],
};

const ROOT = workspace({ '.qac/owners.json': JSON.stringify({ 'refresh rate': REFRESH }) });
const at = relative => path.join(ROOT, relative);
const entries = loadEntryOwners(ROOT);

const found = (content, relative = 'plugins/demo/src/lib.rs') =>
    ownerViolations(relative, content, null, entries, at(relative)).map(violation => `${violation.line}: ${violation.what}`);

const refused = [
    ['mode_refresh_rate called', 'fn f(m: &ModeInfo) -> Duration {\n    mode_refresh_rate(m)\n}\n', ['2: refresh rate outside its owner: mode_refresh_rate']],
    ['mode_refresh_rate imported', 'use gpui::platform::mode_refresh_rate;\n', ['1: refresh rate outside its owner: mode_refresh_rate']],
    ['mode_frame_period called', 'let period = mode_frame_period(&mode);\n', ['1: refresh rate outside its owner: mode_frame_period']],
    ['dmDisplayFrequency read', 'let hz = devmode.dmDisplayFrequency;\n', ['1: refresh rate outside its owner: dmDisplayFrequency']],
    ['dmDisplayFrequency written', 'devmode.dmDisplayFrequency = 60;\n', ['1: refresh rate outside its owner: dmDisplayFrequency']],
    ['CGDisplayModeGetRefreshRate declared', 'extern "C" {\n    fn CGDisplayModeGetRefreshRate(mode: *mut c_void) -> f64;\n}\n', ['2: refresh rate outside its owner: CGDisplayModeGetRefreshRate']],
    ['vrefresh read', 'let rate = mode.vrefresh;\n', ['1: refresh rate outside its owner: vrefresh']],
    ['a vrefresh field of a struct', 'struct Mode {\n    vrefresh: u32,\n}\n', ['2: refresh rate outside its owner: vrefresh']],
    ['two names', 'let a = mode_refresh_rate(m);\nlet b = m.vrefresh;\n', ['1: refresh rate outside its owner: mode_refresh_rate', '2: refresh rate outside its owner: vrefresh']],
    ['a plugin of the same prefix as an owner', 'let hz = devmode.dmDisplayFrequency;\n', ['1: refresh rate outside its owner: dmDisplayFrequency'], 'plugins/monitor-extras/src/lib.rs'],
    ['libs/windowing outside its display folder', 'let hz = devmode.dmDisplayFrequency;\n', ['1: refresh rate outside its owner: dmDisplayFrequency'], 'libs/windowing/src/window.rs'],
];

const allowed = [
    ['refresh_hz, which is display data', 'let hz = display.refresh_hz;\nstruct Mode { refresh_hz: u32 }\n'],
    ['a longer identifier', 'let a = mode_refresh_rate_hz;\nlet b = my_vrefresh;\nlet c = vrefresh2;\n'],
    ['a comment', '// reads dmDisplayFrequency\n/// see vrefresh\nfn f() {}\n'],
    ['a string', 'const NAME: &str = "vrefresh";\nconst API: &str = "CGDisplayModeGetRefreshRate";\n'],
    ['test code', '#[cfg(test)]\nmod tests {\n    fn f() { let _ = mode_refresh_rate(m); }\n}\n'],
    ['an exception of the entry', 'let rate = mode.vrefresh;\n', 'plugins/demo/src/legacy.rs'],
    ['a test file', 'let rate = mode.vrefresh;\n', 'plugins/demo/tests/modes.rs'],
    ['vendor/gpui', 'pub fn mode_refresh_rate(m: &ModeInfo) -> Duration { todo!() }\n', 'vendor/gpui/src/platform/linux/x11/client.rs'],
    ['libs/windowing display data', 'let refresh = unsafe { CGDisplayModeGetRefreshRate(mode) };\n', 'libs/windowing/src/display/platform/macos/mod.rs'],
    ['plugins/monitor', 'devmode.dmDisplayFrequency = setting.refresh_hz;\n', 'plugins/monitor/src/platform/windows/display.rs'],
    ['libs/frame-pacing', 'let period = mode_frame_period(&mode);\n', 'libs/frame-pacing/src/lib.rs'],
    ['a non-Rust file', 'vrefresh\n', 'plugins/demo/README.md'],
];

for (const [name, content, expected, relative] of refused) {
    test(`refused: ${name}`, () => assert.deepEqual(found(content, relative), expected));
}

for (const [name, content, relative] of allowed) {
    test(`allowed: ${name}`, () => assert.deepEqual(found(content, relative), []));
}

test('only names the edit adds are judged', () => {
    const before = 'let rate = mode.vrefresh;\n';
    assert.deepEqual(newViolations('plugins/demo/src/lib.rs', before, before, ROOT), []);
    assert.deepEqual(newViolations('plugins/demo/src/lib.rs', before, `// note\n${before}`, ROOT), []);
    assert.equal(newViolations('plugins/demo/src/lib.rs', before, `${before}let two = mode.vrefresh;\n`, ROOT).length, 1);
    assert.equal(newViolations('plugins/demo/src/lib.rs', before, `${before}let hz = d.dmDisplayFrequency;\n`, ROOT).length, 1);
    assert.deepEqual(newViolations('plugins/demo/src/lib.rs', null, 'let hz = d.refresh_hz;\n', ROOT), []);
});

test('the message names the owner and what to use', () => {
    const text = formatViolations('plugins/demo/src/lib.rs', newViolations('plugins/demo/src/lib.rs', null, 'let r = mode.vrefresh;\n', ROOT));
    assert.match(text, /plugins\/demo\/src\/lib\.rs:1 refresh rate outside its owner: vrefresh/);
    assert.match(text, /use: qol_frame_pacing/);
});

test('hook: a Write that reads a refresh rate outside the owners is blocked, an owner folder is not', () => {
    const outside = place(ROOT, 'plugins/shot/src/hook.rs', 'fn run() {}\n');
    const blocked = writeHook(outside, 'fn run() {\n    let _ = mode_refresh_rate(m);\n}\n');
    assert.equal(blocked.status, 2);
    assert.match(blocked.stderr, /owner violation/);
    assert.match(blocked.stderr, /refresh rate outside its owner: mode_refresh_rate/);
    assert.match(blocked.stderr, /qol_frame_pacing/);
    const inside = place(ROOT, 'libs/frame-pacing/src/hook.rs', 'fn run() {}\n');
    assert.equal(writeHook(inside, 'fn run() {\n    let _ = mode_refresh_rate(m);\n}\n').status, 0);
    const kept = place(ROOT, 'plugins/shot/src/kept.rs', 'fn run() {\n    let _ = mode.vrefresh;\n}\n');
    assert.equal(editHook(kept, 'fn run() {', 'fn run_it() {').status, 0);
});

test('lint: judged against the base, a read the change did not add is not reported', () => {
    const file = place(ROOT, 'plugins/shot/src/lint.rs');
    const content = 'fn f() { let _ = mode.vrefresh; }\n';
    assert.equal(lintFile(file, content, null).length, 1);
    assert.equal(lintFile(file, content, content).length, 0);
});
