'use strict';

const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');

const { newViolations } = require('../bin/qol-eager-drop-guard.cjs');
const { workspace } = require('./added-guard-harness.cjs');

const FILE = path.join(workspace(), 'libs/windowing/src/platform/macos/ffi.rs');
const found = (content, baseline = null) =>
    newViolations(FILE, baseline, content).map(violation => `${violation.line}:${violation.key}`);

const GUARD = 'struct Cf(CfRef);\n\nimpl Drop for Cf {\n    fn drop(&mut self) {\n        unsafe { CFRelease(self.0) }\n    }\n}\n\n';

const refused = [
    ['then_some of Self in its impl', `${GUARD}impl Cf {\n    fn owning(created: CfRef) -> Option<Self> {\n        (!created.is_null()).then_some(Self(created))\n    }\n}\n`, ['11:then_some:Cf']],
    ['then_some of the named type', `${GUARD}fn wrap(created: CfRef) -> Option<Cf> {\n    (!created.is_null()).then_some(Cf(created))\n}\n`, ['10:then_some:Cf']],
    ['unwrap_or of the named type', `${GUARD}fn wrap(found: Option<Cf>) -> Cf {\n    found.unwrap_or(Cf(empty()))\n}\n`, ['10:unwrap_or:Cf']],
    ['a generic Drop impl', 'struct Guard<T>(T);\n\nimpl<T> std::ops::Drop for Guard<T> {\n    fn drop(&mut self) {}\n}\n\nimpl<T> Guard<T> {\n    fn new(value: T, ok: bool) -> Option<Self> {\n        ok.then_some(Self(value))\n    }\n}\n', ['9:then_some:Guard']],
];

for (const [name, content, expected] of refused) {
    test(`refuses ${name}`, () => assert.deepStrictEqual(found(content), expected));
}

const allowedCases = [
    ['a lazy then', `${GUARD}impl Cf {\n    fn owning(created: CfRef) -> Option<Self> {\n        (!created.is_null()).then(|| Self(created))\n    }\n}\n`],
    ['then_some of a type without Drop', 'struct Chord(char);\n\nimpl Chord {\n    fn new(letter: char) -> Option<Self> {\n        letter.is_ascii_lowercase().then_some(Self(letter))\n    }\n}\n'],
    ['then_some of Self in another impl', `${GUARD}struct Id(u32);\n\nimpl Id {\n    fn new(value: u32) -> Option<Self> {\n        (value > 0).then_some(Self(value))\n    }\n}\n`],
    ['test code', `${GUARD}#[cfg(test)]\nmod tests {\n    fn wrap(created: CfRef) -> Option<Cf> {\n        (!created.is_null()).then_some(Cf(created))\n    }\n}\n`],
];

for (const [name, content] of allowedCases) {
    test(`allows ${name}`, () => assert.deepStrictEqual(found(content), []));
}

test('keeps an eager build the file already had', () => {
    const before = `${GUARD}fn wrap(created: CfRef) -> Option<Cf> {\n    (!created.is_null()).then_some(Cf(created))\n}\n`;
    assert.deepStrictEqual(found(`${before}\nfn other() {}\n`, before), []);
});
