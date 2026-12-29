'use strict';

const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');

const { lintFile } = require('../bin/check-qol-arch-code.cjs');
const { newViolations, BY_HAND } = require('../bin/qol-host-change-guard.cjs');
const { workspace, writeHook } = require('./added-guard-harness.cjs');

const RULE = 'plugins/pads/src/rule/mod.rs';
const HEAL = 'plugins/pads/src/keep.rs';
const APP = 'plugins/pads/src/app.rs';

const RULE_SOURCE = 'const RULE: &str = "/etc/udev/rules.d/70-pads.rules";\npub fn write() -> Result<()> {\n    elevation::run_privileged("pads", SCRIPT, &[])\n}\n';
const HEAL_SOURCE = `pub fn follow(why: Trigger) {
    Runner::new(Policy::once()).run(&Keep { wanted: config::load().keep }, &why);
}
impl Heal for Keep {
    fn triggers(&self) -> &'static [Trigger] {
        &[Trigger::Startup, Trigger::SettingsChanged]
    }
    fn repair(&self) -> Result<Repaired> {
        crate::rule::write()
    }
}
#[cfg(test)]
mod tests {
    #[test]
    fn conforms() {
        heal::conformance(&Keep { wanted: true });
        for why in [Trigger::Startup, Trigger::SettingsChanged] {
            restored(why);
        }
    }
}
`;
const APP_SOURCE = 'fn start() {\n    keep::follow(Trigger::Startup);\n}\nfn changed() {\n    keep::follow(Trigger::SettingsChanged);\n}\n';

const FILES = { [RULE]: RULE_SOURCE, [HEAL]: HEAL_SOURCE, [APP]: APP_SOURCE };

function keys(files, file, content = files[file]) {
    const root = workspace(files);
    return newViolations(path.join(root, file), null, content).map(violation => violation.key);
}

test('a root change that a heal keeps as a setting says passes, and so does the heal', () => {
    for (const file of [RULE, HEAL, APP]) assert.deepEqual(keys(FILES, file), []);
});

test('a root change no heal follows is refused', () => {
    const place = ['place:/etc/udev/rules.d/70-pads.rules'];
    assert.deepEqual(keys({ [RULE]: RULE_SOURCE }, RULE), place);
    assert.deepEqual(keys({ ...FILES, [HEAL]: HEAL_SOURCE.replaceAll('crate::rule::write()', 'other()') }, RULE), place);
    assert.deepEqual(keys({ ...FILES, [HEAL]: HEAL_SOURCE.replaceAll(', Trigger::SettingsChanged', '') }, RULE), place);
    assert.deepEqual(keys({ [RULE]: RULE_SOURCE, 'plugins/other/src/keep.rs': HEAL_SOURCE }, RULE), place);
});

test('the root command may sit in another file of the crate, and a script counts', () => {
    const script = 'const SCRIPT: &str = "set -e\nprintf x > /etc/modprobe.d/pads.conf\n";\n';
    assert.deepEqual(keys({ [RULE]: script, 'plugins/pads/src/root.rs': 'fn go() { run_privileged(a, b, c); }\n' }, RULE), ['place:/etc/modprobe.d/pads.conf']);
    assert.deepEqual(keys({ [RULE]: script }, RULE), []);
});

test('macOS and firewall places need no root call in the crate', () => {
    assert.deepEqual(keys({ [RULE]: 'const JOB: &str = "/Library/LaunchDaemons/pads.plist";\n' }, RULE), ['place:/Library/LaunchDaemons/pads.plist']);
    assert.deepEqual(keys({ [RULE]: 'fn add() -> String { format!("advfirewall firewall add rule name={NAME}") }\n' }, RULE), ['place:advfirewall firewall add rule']);
    assert.deepEqual(keys({ [RULE]: 'fn gone() -> String { format!("advfirewall firewall delete rule name={NAME}") }\n' }, RULE), []);
});

test('a library place may be kept by a heal of an app', () => {
    const library = 'libs/fixes/src/rule/mod.rs';
    assert.deepEqual(keys({ [library]: RULE_SOURCE }, library), ['place:/etc/udev/rules.d/70-pads.rules']);
    assert.deepEqual(keys({ [library]: RULE_SOURCE, 'apps/tray/src/keep.rs': HEAL_SOURCE.replace('crate::rule', 'fixes::rule') }, library), []);
});

test('reads, help text, tests and the files changed by hand pass', () => {
    for (const source of [
        'const ID: &str = "/etc/machine-id";\nfn go() { run_privileged(a, b, c); }\n',
        'const HELP: &str = "Writes /etc/udev/rules.d/x.rules for you.";\nfn go() { run_privileged(a, b, c); }\n',
        '// "/etc/udev/rules.d/x"\nfn go() { run_privileged(a, b, c); }\n',
        `#[cfg(test)]\nmod tests {\n    ${RULE_SOURCE}}\n`,
    ]) assert.deepEqual(keys({ [RULE]: source }, RULE), [], source);
    const [byHand] = BY_HAND.keys();
    assert.deepEqual(keys({ [byHand]: RULE_SOURCE }, byHand), []);
});

test('a heal that follows a setting needs a start, a setting, both tests and both calls', () => {
    const refused = [
        ['startup:Keep', { [HEAL]: HEAL_SOURCE.replace('&[Trigger::Startup, Trigger::SettingsChanged]', '&[Trigger::SettingsChanged]') }],
        ['setting:Keep', { [HEAL]: HEAL_SOURCE.replace('config::load().keep', 'true') }],
        ['test:SettingsChanged:Keep', { [HEAL]: HEAL_SOURCE.replace('in [Trigger::Startup, Trigger::SettingsChanged]', 'in [Trigger::Startup]') }],
        ['test:Startup:Keep', { [HEAL]: HEAL_SOURCE.replace('in [Trigger::Startup, Trigger::SettingsChanged]', 'in [Trigger::SettingsChanged]') }],
        ['run:SettingsChanged:Keep', { [APP]: APP_SOURCE.replace('keep::follow(Trigger::SettingsChanged)', 'todo()') }],
        ['run:Startup:Keep', { [APP]: APP_SOURCE.replace('keep::follow(Trigger::Startup)', 'todo()') }],
    ];
    for (const [key, change] of refused) assert.deepEqual(keys({ ...FILES, ...change }, HEAL), [key]);
});

test('a heal that lists no changed setting is not judged', () => {
    assert.deepEqual(keys({ [HEAL]: HEAL_SOURCE.replaceAll('Trigger::SettingsChanged', 'Trigger::Promoted') }, HEAL), []);
});

test('the edit hook refuses and the lint reports, also when the file did not change', () => {
    const root = workspace({ [RULE]: RULE_SOURCE });
    const file = path.join(root, RULE);
    const denied = writeHook(file, RULE_SOURCE);
    assert.equal(denied.status, 2);
    assert.match(denied.stderr, /no heal of this crate keeps it as a setting says[\s\S]*Enforcement: host change guard/);
    assert.ok(lintFile(file, RULE_SOURCE, RULE_SOURCE).some(message => message.includes('host change violation')));
});
