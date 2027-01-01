'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { switchFirstViolations } = require('../bin/switch-first.cjs');
const { designViolations, newViolations } = require('../bin/qol-design-guard.cjs');

const SOURCE = 'plugins/fixture/src/app/mod.rs';
const reason = text => 'fn reason() -> String { "' + text + '".to_owned() }\n';
const findings = (body, relative = SOURCE) => switchFirstViolations(relative, body);

const ASKS = [
    'Turn on a cursor for each mouse first.',
    'Turn a cursor for each mouse on first.',
    'Switch on Clipboard to change this.',
    'Enable the verifier first',
    'First turn on Keep secrets.',
    'Before you set this, turn on Keep secrets.',
    'Needs Keep secrets turned on',
    'Requires residency to be enabled',
    'Keep secrets must be turned on',
    'Only works while Keep secrets is on',
    'Unavailable until you turn on Keep secrets',
];

const FINE = [
    'Gets its own cursor when this setting is on',
    'Flip it each time, or only turn it on or off.',
    'Open Linked devices on the other device. Both need to be on this network.',
    'Turn on Bluetooth in System Settings first.',
    'Needs an X11 desktop.',
    'Turn off GameMode first.',
];

for (const text of ASKS) {
    test('sends to a switch: ' + text, () => {
        const found = findings(reason(text));
        assert.deepStrictEqual(found.map(one => one.rule), ['switch-first']);
    });
}

for (const text of FINE) {
    test('fine: ' + text, () => assert.deepStrictEqual(findings(reason(text)), []));
}

test('logs, returned errors, the command line, the doctor and tests keep their words', () => {
    assert.deepStrictEqual(findings('fn set() -> Result<()> { bail!("Turn on residency first") }\n'), []);
    assert.deepStrictEqual(findings('fn set() { log::warn!("Turn on residency first"); }\n'), []);
    assert.deepStrictEqual(findings('#[cfg(test)]\nmod tests { const OLD: &str = "Turn on residency first"; }\n'), []);
    for (const relative of ['plugins/fixture/src/cli.rs', 'plugins/fixture/src/doctor/mod.rs']) {
        assert.deepStrictEqual(findings(reason(ASKS[0]), relative), [], relative);
    }
});

test('the tray and the kit are held too', () => {
    for (const relative of ['apps/tray/src/settings_surface/platform/core.rs', 'libs/gpui/src/settings_panel/rows.rs']) {
        assert.strictEqual(findings(reason(ASKS[0]), relative).length, 1, relative);
    }
});

test('a long text is read at once', () => {
    const started = Date.now();
    findings(reason('Turn' + ' on x'.repeat(50000)));
    findings(reason('Turn' + ' x'.repeat(190)));
    assert.ok(Date.now() - started < 1000);
});

test('an edit that leaves one in the file is denied', () => {
    const count = found => found.filter(one => one.rule === 'switch-first').length;
    const existing = reason(ASKS[0]);
    assert.strictEqual(count(designViolations(SOURCE, existing, '/nowhere')), 1);
    assert.strictEqual(count(newViolations(SOURCE, existing, existing + 'fn other() {}\n', '/nowhere')), 1);
    assert.strictEqual(count(newViolations(SOURCE, existing, reason(FINE[0]), '/nowhere')), 0);
});
