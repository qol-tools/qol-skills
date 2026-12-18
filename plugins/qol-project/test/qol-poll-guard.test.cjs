'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const { newViolations } = require('../bin/qol-poll-guard.cjs');
const { workspace, place, writeHook, editHook } = require('./added-guard-harness.cjs');

const ROOT = workspace();
const at = relative => path.join(ROOT, relative);
const FILE = at('plugins/sound/src/watch/mod.rs');

const found = (content, baseline = null, file = FILE) =>
    newViolations(file, baseline, content).map(violation => `${violation.line}:${violation.key}`);

const refused = [
    ['a thread sleep in a loop', 'fn run() {\n    loop {\n        std::thread::sleep(POLL);\n    }\n}\n', ['3:sleep:std::thread::sleep(POLL)']],
    ['an imported sleep in a while', 'fn run() {\n    while !done() {\n        sleep(Duration::from_millis(250));\n    }\n}\n', ['3:sleep:sleep(Duration::from_millis(250))']],
    ['a tokio sleep in a for', 'async fn run() {\n    for _ in 0..10 {\n        tokio::time::sleep(STEP).await;\n    }\n}\n', ['3:sleep:tokio::time::sleep(STEP)']],
    ['a gpui timer in a loop', 'async fn run() {\n    loop {\n        executor.timer(RECHECK).await;\n    }\n}\n', ['3:timer:timer(RECHECK)']],
    ['a smol timer in a loop', 'async fn run() {\n    loop {\n        smol::Timer::after(WAIT).await;\n    }\n}\n', ['3:timer:smol::Timer::after(WAIT)']],
    ['a park timeout in a loop', 'fn run() {\n    while running() {\n        std::thread::park_timeout(TICK);\n    }\n}\n', ['3:park:std::thread::park_timeout(TICK)']],
    ['a tokio interval in a loop', 'async fn run() {\n    loop {\n        let mut ticks = tokio::time::interval(TICK);\n        ticks.tick().await;\n    }\n}\n', ['3:interval:tokio::time::interval(TICK)']],
    ['a timer raced against an event in a loop', 'async fn run() {\n    loop {\n        select(events.next(), executor.timer(wait.min(RECHECK))).await;\n    }\n}\n', ['3:timer:timer(wait.min(RECHECK))']],
];

for (const [name, content, expected] of refused) {
    test(`refuses ${name}`, () => assert.deepStrictEqual(found(content), expected));
}

const allowedCases = [
    ['a one-shot sleep outside any loop', 'fn run() {\n    std::thread::sleep(SETTLE);\n}\n'],
    ['a sleep in test code', '#[cfg(test)]\nmod tests {\n    fn run() {\n        loop {\n            std::thread::sleep(POLL);\n        }\n    }\n}\n'],
    ['a function named sleep', 'impl Pad {\n    fn sleep(&self) {\n        loop {\n            self.idle();\n        }\n    }\n}\n'],
    ['a blocking receive with a deadline', 'fn run() {\n    while let Ok(change) = rx.recv_timeout(SETTLE) {\n        merge(change);\n    }\n}\n'],
    ['a sleep in a comment', 'fn run() {\n    loop {\n        // std::thread::sleep(POLL);\n        work();\n    }\n}\n'],
    ['a method called sleep on a value', 'fn run() {\n    loop {\n        device.sleep(MODE);\n    }\n}\n'],
];

for (const [name, content] of allowedCases) {
    test(`allows ${name}`, () => assert.deepStrictEqual(found(content), []));
}

test('judges only polls the edit adds', () => {
    const before = 'fn run() {\n    loop {\n        std::thread::sleep(POLL);\n    }\n}\n';
    const after = 'fn run() {\n    loop {\n        std::thread::sleep(POLL);\n        work();\n    }\n}\n';
    assert.deepStrictEqual(found(after, before), []);
    const more = 'fn run() {\n    loop {\n        std::thread::sleep(POLL);\n    }\n    loop {\n        std::thread::sleep(POLL);\n    }\n}\n';
    assert.deepStrictEqual(found(more, before), ['6:sleep:std::thread::sleep(POLL)']);
});

test('lets a registered poll through only with a reason and only in its file', () => {
    const root = workspace();
    const relative = 'plugins/clipboard/src/watch/mod.rs';
    const file = place(root, relative);
    const content = 'fn run() {\n    loop {\n        std::thread::sleep(CHANGE_COUNT_POLL);\n    }\n}\n';
    const registry = path.join(root, '.qac/polls.json');
    place(root, '.qac/polls.json', JSON.stringify({ allow: [{ path: relative, text: 'sleep(CHANGE_COUNT_POLL)', why: '' }] }));
    assert.strictEqual(newViolations(file, null, content).length, 1);
    place(root, '.qac/polls.json', JSON.stringify({ allow: [{ path: relative, text: 'sleep(CHANGE_COUNT_POLL)', why: 'macOS has no pasteboard change event' }] }));
    const later = Date.now() / 1000 + 5;
    fs.utimesSync(registry, later, later);
    assert.deepStrictEqual(newViolations(file, null, content), []);
    const elsewhere = place(root, 'plugins/clipboard/src/other.rs');
    assert.strictEqual(newViolations(elsewhere, null, content).length, 1);
});

test('the hook denies a new poll and names the registry', () => {
    const file = place(ROOT, 'plugins/sound/src/app/mod.rs', 'fn run() {}\n');
    const result = editHook(file, 'fn run() {}\n', 'fn run() {\n    loop {\n        std::thread::sleep(POLL);\n    }\n}\n');
    assert.strictEqual(result.status, 2);
    assert.match(result.stderr, /poll violation/);
    assert.match(result.stderr, /\.qac\/polls\.json/);
});

test('the hook lets an edit through that keeps an existing poll', () => {
    const before = 'fn run() {\n    loop {\n        std::thread::sleep(POLL);\n    }\n}\n';
    const file = place(ROOT, 'plugins/sound/src/app/keep.rs', before);
    const result = editHook(file, 'std::thread::sleep(POLL);\n', 'std::thread::sleep(POLL);\n        work();\n');
    assert.strictEqual(result.status, 0, result.stderr);
    assert.strictEqual(writeHook(at('plugins/sound/src/app/clean.rs'), 'fn run() {}\n').status, 0);
});
