'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const { lintFile } = require('../bin/check-qol-arch-code.cjs');
const { newViolations, formatViolations } = require('../bin/qol-motion-guard.cjs');
const { workspace, place, writeHook, editHook } = require('./added-guard-harness.cjs');

const ROOT = workspace();
const at = relative => path.join(ROOT, relative);
const FILE = at('plugins/demo/src/ui/drag.rs');

const found = (content, baseline = null, file = FILE) =>
    newViolations(file, baseline, content).map(violation => `${violation.line}:${violation.key}`);

const looping = (timer, body = 'view.update(cx, |view, cx| cx.notify());', head = 'loop {') =>
    `fn run(cx: &mut AsyncApp) {\n    ${head}\n        ${timer}.await;\n        ${body}\n    }\n}\n`;
const BACKGROUND = 'cx.background_executor().timer';

const refused = [
    ['16 ms and notify', looping(`${BACKGROUND}(Duration::from_millis(16))`), ['3:timer:Duration::from_millis(16)']],
    ['33 ms and notify', looping(`${BACKGROUND}(Duration::from_millis(33))`), ['3:timer:Duration::from_millis(33)']],
    ['exactly 50 ms', looping(`${BACKGROUND}(Duration::from_millis(50))`), ['3:timer:Duration::from_millis(50)']],
    ['a path-qualified Duration', looping(`${BACKGROUND}(std::time::Duration::from_millis(8))`), ['3:timer:std::time::Duration::from_millis(8)']],
    ['a literal with a suffix', looping(`${BACKGROUND}(Duration::from_millis(16_u64))`), ['3:timer:Duration::from_millis(16_u64)']],
    ['microseconds', looping(`${BACKGROUND}(Duration::from_micros(16_666))`), ['3:timer:Duration::from_micros(16_666)']],
    ['a second divided into nanoseconds', looping(`${BACKGROUND}(Duration::from_nanos(1_000_000_000 / 60))`), ['3:timer:Duration::from_nanos(1_000_000_000 / 60)']],
    ['a second divided into milliseconds', looping(`${BACKGROUND}(Duration::from_millis(1000 / 60))`), ['3:timer:Duration::from_millis(1000 / 60)']],
    ['float seconds', looping(`${BACKGROUND}(Duration::from_secs_f32(1.0 / 60.0))`), ['3:timer:Duration::from_secs_f32(1.0 / 60.0)']],
    ['a Duration constant of the file', `const TICK: Duration = Duration::from_millis(33);\n${looping(`${BACKGROUND}(TICK)`)}`, ['4:timer:TICK']],
    ['a pub const of the file through Self', `impl View {\n    pub const TICK: Duration = Duration::from_millis(20);\n}\n${looping(`${BACKGROUND}(Self::TICK)`)}`, ['6:timer:Self::TICK']],
    ['a millisecond constant inside from_millis', `const POLL_MS: u64 = 16;\n${looping(`${BACKGROUND}(Duration::from_millis(POLL_MS))`)}`, ['4:timer:Duration::from_millis(POLL_MS)']],
    ['a constant built from another constant', `const FRAME_MS: u64 = 16;\nconst TICK: Duration = Duration::from_millis(FRAME_MS);\n${looping(`${BACKGROUND}(TICK)`)}`, ['5:timer:TICK']],
    ['an executor handle', looping('executor.timer(Duration::from_millis(16))'), ['3:timer:Duration::from_millis(16)']],
    ['a while loop', looping(`${BACKGROUND}(Duration::from_millis(16))`, undefined, 'while running.load(Ordering::Relaxed) {'), ['3:timer:Duration::from_millis(16)']],
    ['a for loop', looping(`${BACKGROUND}(Duration::from_millis(16))`, undefined, 'for _ in 0..FRAMES {'), ['3:timer:Duration::from_millis(16)']],
    ['a labeled loop', looping(`${BACKGROUND}(Duration::from_millis(16))`, undefined, "'frames: loop {"), ['3:timer:Duration::from_millis(16)']],
    ['an async closure that is a loop', 'fn run(cx: &mut App) {\n    cx.spawn(async move |cx| loop {\n        cx.background_executor().timer(Duration::from_millis(16)).await;\n        cx.refresh_windows();\n    });\n}\n', ['3:timer:Duration::from_millis(16)']],
    ['a loop in an async block after a return', 'fn run() {\n    if skip { return; }\n    loop {\n        t.timer(Duration::from_millis(16)).await;\n        cx.notify();\n    }\n}\n', ['4:timer:Duration::from_millis(16)']],
    ['refresh', looping(`${BACKGROUND}(Duration::from_millis(16))`, 'window.refresh();'), ['3:timer:Duration::from_millis(16)']],
    ['refresh_windows', looping(`${BACKGROUND}(Duration::from_millis(16))`, 'cx.refresh_windows();'), ['3:timer:Duration::from_millis(16)']],
    ['notify_all', looping(`${BACKGROUND}(Duration::from_millis(16))`, 'self.notify_all(cx);'), ['3:timer:Duration::from_millis(16)']],
    ['a wake call', looping(`${BACKGROUND}(Duration::from_millis(16))`, 'waker.wake();'), ['3:timer:Duration::from_millis(16)']],
    ['a send on a wake channel', looping(`${BACKGROUND}(Duration::from_millis(16))`, 'wake_tx.send(()).ok();'), ['3:timer:Duration::from_millis(16)']],
    ['a Wake event sent', looping(`${BACKGROUND}(Duration::from_millis(16))`, 'proxy.send_event(UserEvent::Wake);'), ['3:timer:Duration::from_millis(16)']],
    ['notify reached through a helper of the file', `fn step(cx: &mut Context<View>) {\n    cx.notify();\n}\n${looping(`${BACKGROUND}(Duration::from_millis(16))`, 'view.update(cx, |view, cx| view.step(cx));')}`, ['6:timer:Duration::from_millis(16)']],
    ['notify reached through two helpers', `fn step(cx: &mut Context<View>) {\n    paint(cx);\n}\nfn paint(cx: &mut Context<View>) {\n    cx.notify();\n}\n${looping(`${BACKGROUND}(Duration::from_millis(16))`, 'step(cx);')}`, ['9:timer:Duration::from_millis(16)']],
    ['two timers, one loop', `fn run() {\n    loop {\n        a.timer(Duration::from_millis(16)).await;\n        b.timer(Duration::from_millis(33)).await;\n        cx.notify();\n    }\n}\n`, ['3:timer:Duration::from_millis(16)', '4:timer:Duration::from_millis(33)']],
    ['a notify after a branch', looping(`${BACKGROUND}(Duration::from_millis(16))`, 'if done() { break; }\n        cx.notify();'), ['3:timer:Duration::from_millis(16)']],
    ['a notify inside the condition of a branch', looping(`${BACKGROUND}(Duration::from_millis(16))`, 'if this.update(cx, |_, cx| { cx.notify(); }).is_err() { break; }'), ['3:timer:Duration::from_millis(16)']],
    ['a timer in a nested loop of a notifying loop', 'fn run() {\n    loop {\n        for _ in 0..3 {\n            t.timer(Duration::from_millis(16)).await;\n        }\n        cx.notify();\n    }\n}\n', ['4:timer:Duration::from_millis(16)']],
];

const allowed = [
    ['51 ms', looping(`${BACKGROUND}(Duration::from_millis(51))`)],
    ['100 ms', looping(`${BACKGROUND}(Duration::from_millis(100))`)],
    ['seconds', looping(`${BACKGROUND}(Duration::from_secs(1))`)],
    ['a long constant', `const TICK: Duration = Duration::from_millis(500);\n${looping(`${BACKGROUND}(TICK)`)}`],
    ['a constant of another file', looping(`${BACKGROUND}(qol_theme::SETTLE_INPUT)`)],
    ['a theme duration field', looping(`${BACKGROUND}(qol_theme::Motion::SETTLE.duration)`)],
    ['a variable', looping(`${BACKGROUND}(delay)`)],
    ['a computed delay', looping(`${BACKGROUND}(Duration::from_millis(step * 4))`)],
    ['a loop that never reaches a notify', looping(`${BACKGROUND}(Duration::from_millis(16))`, 'poll_state();')],
    ['a notify only when the data changed', looping(`${BACKGROUND}(Duration::from_millis(50))`, 'if let Some(image) = capture() {\n            view.update(cx, |_, cx| cx.notify());\n        }')],
    ['a notify in an else branch', looping(`${BACKGROUND}(Duration::from_millis(16))`, 'if same() { continue; } else { cx.notify(); }')],
    ['a notify in a match arm', looping(`${BACKGROUND}(Duration::from_millis(16))`, 'match poll() {\n            Some(_) => cx.notify(),\n            None => {}\n        }')],
    ['a notify after a pass that can skip', looping(`${BACKGROUND}(Duration::from_millis(50))`, 'if unchanged() { continue; }\n        cx.notify();')],
    ['a notify after a let else that skips', looping(`${BACKGROUND}(Duration::from_millis(50))`, 'let Some(image) = capture() else { continue; };\n        cx.notify();')],
    ['a notify after the loop', 'fn run() {\n    loop {\n        t.timer(Duration::from_millis(16)).await;\n        if done() { break; }\n    }\n    cx.notify();\n}\n'],
    ['a notify before the loop', 'fn run() {\n    cx.notify();\n    loop {\n        t.timer(Duration::from_millis(16)).await;\n    }\n}\n'],
    ['a timer outside the loop', 'fn run() {\n    t.timer(Duration::from_millis(16)).await;\n    loop {\n        cx.notify();\n    }\n}\n'],
    ['a timer with no loop', 'fn schedule(cx: &mut Context<Self>) {\n    cx.spawn(async move |this, cx| {\n        cx.background_executor().timer(Duration::from_millis(16)).await;\n        this.update(cx, |_, cx| cx.notify());\n    });\n}\n'],
    ['a helper that does not notify', `fn step(cx: &mut Context<View>) {\n    log(cx);\n}\n${looping(`${BACKGROUND}(Duration::from_millis(16))`, 'step(cx);')}`],
    ['a notify in an impl header loop lookalike', 'impl Drop for Ticker {\n    fn drop(&mut self) {\n        self.cx.notify();\n        self.executor.timer(Duration::from_millis(16));\n    }\n}\n'],
    ['a higher-ranked bound', 'fn run<F>(f: F)\nwhere\n    F: for<\'a> Fn(&\'a str),\n{\n    t.timer(Duration::from_millis(16));\n    cx.notify();\n}\n'],
    ['a loop word inside a name', 'fn run() {\n    let main_loop = 1;\n    t.timer(Duration::from_millis(16));\n    cx.notify();\n}\n'],
    ['a timer method of another receiver spelled timer_ms', looping('clock.timer_ms(16)')],
    ['a comment', '// loop { cx.background_executor().timer(Duration::from_millis(16)); cx.notify(); }\nfn run() {}\n'],
    ['a string', 'const SAMPLE: &str = "loop { x.timer(Duration::from_millis(16)); cx.notify(); }";\n'],
    ['test code', `#[cfg(test)]\nmod tests {\n${looping(`${BACKGROUND}(Duration::from_millis(16))`)}}\n`],
    ['a divisor that is a variable', looping(`${BACKGROUND}(Duration::from_nanos(1_000_000_000 / hz))`)],
];

for (const [name, content, expected] of refused) {
    test(`refused: ${name}`, () => assert.deepEqual(found(content), expected));
}

for (const [name, content] of allowed) {
    test(`allowed: ${name}`, () => assert.deepEqual(found(content), []));
}

const MOTION = looping(`${BACKGROUND}(Duration::from_millis(16))`);

for (const [name, relative] of [
    ['a tests/ folder', 'plugins/demo/tests/drag.rs'],
    ['a tests.rs module', 'plugins/demo/src/ui/tests.rs'],
    ['vendor/', 'vendor/gpui/src/window.rs'],
    ['a non-Rust file', 'plugins/demo/src/ui/drag.txt'],
]) {
    test(`not judged: ${name}`, () => assert.deepEqual(found(MOTION, null, at(relative)), []));
}

test('any folder is judged, not only ui folders', () => {
    assert.deepEqual(found(MOTION, null, at('libs/gpui/src/surface/mod.rs')), ['3:timer:Duration::from_millis(16)']);
    assert.deepEqual(found(MOTION, null, at('apps/tray/src/main.rs')), ['3:timer:Duration::from_millis(16)']);
});

test('only timers the edit adds are judged', () => {
    assert.deepEqual(found(MOTION, MOTION), []);
    assert.deepEqual(found(`// header\n\n${MOTION}`, MOTION), []);
    const second = `${MOTION}${looping(`${BACKGROUND}(Duration::from_millis(16))`).replace('fn run', 'fn run_again')}`;
    assert.deepEqual(found(second, MOTION), ['9:timer:Duration::from_millis(16)']);
    const faster = looping(`${BACKGROUND}(Duration::from_millis(8))`);
    assert.deepEqual(found(faster, MOTION), ['3:timer:Duration::from_millis(8)']);
    assert.deepEqual(found(MOTION, looping(`${BACKGROUND}(Duration::from_millis(100))`)), ['3:timer:Duration::from_millis(16)']);
});

test('the message names the wait and the frame calls that replace it', () => {
    const text = formatViolations(newViolations(FILE, null, MOTION));
    assert.match(text, /line 3: \.timer\(Duration::from_millis\(16\)\) waits 16 ms/);
    assert.match(text, /request_animation_frame/);
    assert.match(formatViolations(newViolations(FILE, null, looping(`${BACKGROUND}(Duration::from_nanos(1_000_000_000 / 60))`))), /waits 16\.667 ms/);
});

test('hook: a Write that adds a timer loop is blocked, an Edit that slows it passes', () => {
    const file = place(ROOT, 'plugins/demo/src/ui/hook.rs', 'fn run() {}\n');
    const blocked = writeHook(file, MOTION);
    assert.equal(blocked.status, 2);
    assert.match(blocked.stderr, /timer loop violation/);
    assert.match(blocked.stderr, /line 3: \.timer\(Duration::from_millis\(16\)\)/);
    assert.match(blocked.stderr, /request_animation_frame/);
    assert.match(blocked.stderr, /"Enforcement: timer loop guard"/);
    fs.writeFileSync(file, MOTION);
    assert.equal(editHook(file, 'from_millis(16)', 'from_millis(250)').status, 0);
    assert.equal(editHook(file, 'cx.notify()', 'cx.notify(); log()').status, 0);
    assert.equal(editHook(file, 'from_millis(16)', 'from_millis(8)').status, 2);
});

test('lint: judged against the base, a timer loop the change did not add is not reported', () => {
    const file = place(ROOT, 'plugins/demo/src/ui/lint.rs');
    assert.equal(lintFile(file, MOTION, null).length, 1);
    assert.equal(lintFile(file, MOTION, MOTION).length, 0);
});
