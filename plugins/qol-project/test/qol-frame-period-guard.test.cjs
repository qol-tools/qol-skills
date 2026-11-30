'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const { lintFile } = require('../bin/check-qol-arch-code.cjs');
const { newViolations, formatViolations } = require('../bin/qol-frame-period-guard.cjs');
const { workspace, place, writeHook, editHook } = require('./added-guard-harness.cjs');

const ROOT = workspace();
const at = relative => path.join(ROOT, relative);
const FILE = at('plugins/shot/src/ui/drag.rs');

const found = (content, baseline = null, file = FILE) =>
    newViolations(file, baseline, content).map(violation => `${violation.line}:${violation.key}`);

const refused = [
    ['16 ms', 'const TICK: Duration = Duration::from_millis(16);\n', ['1:Duration::from_millis(16)']],
    ['17 ms', 'let wait = Duration::from_millis(17);\n', ['1:Duration::from_millis(17)']],
    ['33 ms', 'let wait = Duration::from_millis(33);\n', ['1:Duration::from_millis(33)']],
    ['a path-qualified Duration', 'let wait = std::time::Duration::from_millis(16);\n', ['1:Duration::from_millis(16)']],
    ['a suffixed literal', 'let wait = Duration::from_millis(16u64);\n', ['1:Duration::from_millis(16u64)']],
    ['a separated suffix', 'let wait = Duration::from_millis(33_u64);\n', ['1:Duration::from_millis(33_u64)']],
    ['spaces inside the call', 'let wait = Duration :: from_millis( 16 );\n', ['1:Duration::from_millis(16)']],
    ['a second divided into nanoseconds', 'let wait = Duration::from_nanos(1_000_000_000 / 60);\n', ['1:Duration::from_nanos(1_000_000_000/60)']],
    ['the same without separators', 'let wait = Duration::from_nanos(1000000000 / 30);\n', ['1:Duration::from_nanos(1000000000/30)']],
    ['a second divided into microseconds', 'let wait = Duration::from_micros(1_000_000 / 120);\n', ['1:Duration::from_micros(1_000_000/120)']],
    ['a typed division', 'let wait = Duration::from_nanos(1_000_000_000u64 / 60u64);\n', ['1:Duration::from_nanos(1_000_000_000u64/60u64)']],
    ['a FRAME_ constant', 'pub const FRAME_INTERVAL: Duration = clock();\n', ['1:const FRAME_INTERVAL']],
    ['a private FRAME_ constant', 'const FRAME_BUDGET_MS: u64 = 12;\n', ['1:const FRAME_BUDGET_MS']],
    ['a FRAME_ static', 'static FRAME_PERIOD: AtomicU64 = AtomicU64::new(0);\n', ['1:const FRAME_PERIOD']],
    ['a FRAME_ constant inside an impl', 'impl View {\n    const FRAME_STEP: Duration = Duration::ZERO;\n}\n', ['2:const FRAME_STEP']],
    ['a float FRAME_ constant named in a time unit', 'const FRAME_HZ: f64 = 60.0;\n', ['1:const FRAME_HZ']],
    ['a period and a constant', 'const FRAME_TICK: Duration = Duration::from_millis(16);\n', ['1:Duration::from_millis(16)', '1:const FRAME_TICK']],
    ['a period that paces a loop that draws', 'const TICK: Duration = Duration::from_millis(16);\nfn run() {\n    loop {\n        t.timer(TICK).await;\n        cx.notify();\n    }\n}\n', ['1:Duration::from_millis(16)']],
    ['a period used in a quiet loop and outside one', 'const TICK: Duration = Duration::from_millis(16);\nfn run() {\n    loop {\n        t.timer(TICK).await;\n    }\n    budget(TICK);\n}\n', ['1:Duration::from_millis(16)']],
    ['a period no code uses', 'const TICK: Duration = Duration::from_millis(16);\n', ['1:Duration::from_millis(16)']],
    ['two periods', 'fn a() { let _ = Duration::from_millis(16); }\nfn b() { let _ = Duration::from_millis(33); }\n', ['1:Duration::from_millis(16)', '2:Duration::from_millis(33)']],
];

const allowed = [
    ['15 ms', 'let wait = Duration::from_millis(15);\n'],
    ['18 ms', 'let wait = Duration::from_millis(18);\n'],
    ['32 and 34 ms', 'let a = Duration::from_millis(32);\nlet b = Duration::from_millis(34);\n'],
    ['160 and 1600 ms', 'let a = Duration::from_millis(160);\nlet b = Duration::from_millis(1600);\n'],
    ['a literal that ends in 16', 'let wait = Duration::from_millis(116);\n'],
    ['a variable', 'let wait = Duration::from_millis(period);\n'],
    ['a float', 'let wait = Duration::from_secs_f32(1.0 / 60.0);\n'],
    ['microseconds typed out', 'let wait = Duration::from_micros(16_666);\n'],
    ['a second divided by a variable', 'let wait = Duration::from_nanos(1_000_000_000 / hz);\n'],
    ['a second divided by a call', 'let wait = Duration::from_micros(1_000_000 / rate());\n'],
    ['another dividend', 'let wait = Duration::from_nanos(2_000_000_000 / 60);\n'],
    ['micros with the nanos dividend', 'let wait = Duration::from_micros(1_000_000_000 / 60);\n'],
    ['a frame word inside a constant name', 'const MIN_FRAME_MS: u64 = 4;\nconst SUBFRAME_HEIGHT: f32 = 2.0;\n'],
    ['a FRAME_ constant that is geometry', 'const FRAME_TOP: f32 = HEAD + INSET;\nconst FRAME_SIZE: Pixels = px(4.0);\n'],
    ['a poll interval of a loop that never draws', 'const SAMPLE: Duration = Duration::from_millis(16);\nfn wait() {\n    loop {\n        if hidden() { return; }\n        t.timer(SAMPLE).await;\n    }\n}\n'],
    ['a retry schedule walked by a loop that never draws', 'const RETRIES: [Duration; 2] = [\n    Duration::from_millis(16),\n    Duration::from_millis(50),\n];\nfn retry() {\n    for at in RETRIES {\n        std::thread::sleep(at);\n        reorder();\n    }\n}\n'],
    ['a literal wait inside a loop that never draws', 'fn wait() {\n    while busy() {\n        std::thread::sleep(Duration::from_millis(16));\n    }\n}\n'],
    ['a lowercase frame name', 'const frame_top: f32 = 2.0;\n'],
    ['a frame variable', 'let FRAME_TOP = 2.0;\nfn frames() {}\n'],
    ['a comment', '// Duration::from_millis(16)\n/// const FRAME_INTERVAL\nfn f() {}\n'],
    ['a string', 'const S: &str = "Duration::from_millis(16)";\n'],
    ['test code', '#[cfg(test)]\nmod tests {\n    const FRAME_TICK: Duration = Duration::from_millis(16);\n}\n'],
];

for (const [name, content, expected] of refused) {
    test(`refused: ${name}`, () => assert.deepEqual(found(content), expected));
}

for (const [name, content] of allowed) {
    test(`allowed: ${name}`, () => assert.deepEqual(found(content), []));
}

const PERIOD = 'let wait = Duration::from_millis(16);\n';

const scope = [
    ['libs/gpui', 'libs/gpui/src/activity_animation.rs', true],
    ['a nested libs/gpui folder', 'libs/gpui/src/popup_window/platform/macos.rs', true],
    ['a plugin src/ui folder', 'plugins/shot/src/ui/region_selector/mod.rs', true],
    ['an app src/ui folder', 'apps/tray/src/ui/panel.rs', true],
    ['a deep src/ui folder', 'libs/sessions-engine/src/switchboard/src/ui/view.rs', true],
    ['a picker folder', 'plugins/alt-tab/src/picker/view/mod.rs', true],
    ['a picker file', 'tools/cli/src/dev_console/picker.rs', true],
    ['a picker named file', 'plugins/launcher/src/app_picker.rs', true],
    ['a plugin outside the scope', 'plugins/demo/src/lib.rs', false],
    ['a lib outside the scope', 'libs/process/src/lib.rs', false],
    ['a path that only contains ui', 'plugins/demo/src/guide/mod.rs', false],
    ['a gpui lookalike folder', 'libs/gpui-extras/src/lib.rs', false],
    ['vendor/gpui', 'vendor/gpui/src/platform/linux/x11/client.rs', false],
    ['vendor/gpui src/ui', 'vendor/gpui/src/ui/mod.rs', false],
    ['libs/frame-pacing', 'libs/frame-pacing/src/lib.rs', false],
    ['libs/frame-pacing src/ui', 'libs/frame-pacing/src/ui/mod.rs', false],
    ['libs/windowing display data', 'libs/windowing/src/display/mod.rs', false],
    ['a tests folder inside the scope', 'libs/gpui/tests/pacing.rs', false],
    ['a tests.rs inside the scope', 'plugins/shot/src/ui/tests.rs', false],
];

for (const [name, relative, judged] of scope) {
    test(`scope: ${name} is ${judged ? 'judged' : 'exempt'}`, () => {
        assert.deepEqual(found(PERIOD, null, at(relative)), judged ? ['1:Duration::from_millis(16)'] : []);
    });
}

test('only periods the edit adds are judged', () => {
    assert.deepEqual(found(PERIOD, PERIOD), []);
    assert.deepEqual(found(`// header\n\n${PERIOD}`, PERIOD), []);
    assert.deepEqual(found(`${PERIOD}let more = Duration::from_millis(16);\n`, PERIOD), ['2:Duration::from_millis(16)']);
    assert.deepEqual(found('let wait = Duration::from_millis(33);\n', PERIOD), ['1:Duration::from_millis(33)']);
    assert.deepEqual(found(`${PERIOD}const FRAME_MS: u64 = 2;\n`, `${PERIOD}const FRAME_MS: u64 = 4;\n`), []);
    assert.deepEqual(found(`${PERIOD}const FRAME_BUDGET_MS: u64 = 2;\n`, `${PERIOD}const FRAME_MS: u64 = 4;\n`), ['2:const FRAME_BUDGET_MS']);
});

test('the message names the crate that owns the period', () => {
    const text = formatViolations(newViolations(FILE, null, `${PERIOD}const FRAME_MS: u64 = 2;\n`));
    assert.match(text, /line 1: Duration::from_millis\(16\) hardcodes a frame period; take the period from qol_frame_pacing/);
    assert.match(text, /line 2: const FRAME_MS hardcodes a frame period/);
});

test('hook: a Write that hardcodes a period is blocked, an Edit that removes it passes', () => {
    const file = place(ROOT, 'plugins/shot/src/ui/hook.rs', 'fn run() {}\n');
    const blocked = writeHook(file, PERIOD);
    assert.equal(blocked.status, 2);
    assert.match(blocked.stderr, /frame period violation/);
    assert.match(blocked.stderr, /line 1: Duration::from_millis\(16\)/);
    assert.match(blocked.stderr, /qol_frame_pacing/);
    assert.match(blocked.stderr, /"Enforcement: frame period guard"/);
    fs.writeFileSync(file, PERIOD);
    assert.equal(editHook(file, 'from_millis(16)', 'from_millis(250)').status, 0);
    assert.equal(editHook(file, 'let wait', 'let waited').status, 0);
    assert.equal(editHook(file, 'from_millis(16)', 'from_millis(33)').status, 2);
});

test('hook: a file outside the scope is not blocked', () => {
    const file = place(ROOT, 'plugins/demo/src/lib.rs', 'fn run() {}\n');
    assert.equal(writeHook(file, PERIOD).status, 0);
});

test('lint: judged against the base, a period the change did not add is not reported', () => {
    const file = place(ROOT, 'plugins/shot/src/ui/lint.rs');
    assert.equal(lintFile(file, PERIOD, null).length, 1);
    assert.equal(lintFile(file, PERIOD, PERIOD).length, 0);
});
