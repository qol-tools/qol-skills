'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { OWNER, couldNotViolations } = require('../bin/could-not.cjs');
const { designViolations, newViolations } = require('../bin/qol-design-guard.cjs');

const WINDOW = 'plugins/fixture/src/ui/view.rs';
const source = body => 'use gpui::*;\n' + body + '\n';
const findings = (body, relative = WINDOW) => couldNotViolations(relative, source(body));

const BY_HAND = {
    'a noun that failed': 'fn row() { div().child("Install failed") }',
    'could not at the end': 'fn row() { div().child("This picture could not be opened") }',
    'a name that could not': 'fn row(name: &str) { div().child(format!("{name} could not be restarted.")) }',
    'a contraction': 'const CHECK: &str = "Couldn\'t check for updates";',
    'a typographic contraction': 'const CHECK: &str = "Couldn’t check for updates";',
    'failed to': 'fn row() { div().child("Failed to save") }',
    'unable to': 'fn row() { div().child("Unable to save the hotkey") }',
    'an error prefix': 'fn row() { div().child("Error: no network") }',
    'did not work': 'fn row() { div().child("That did not work") }',
};

const RAW = {
    'the raw error in a pop-up': 'fn tell(error: Error) { send_notification("Shot", &error.to_string()); }',
    'the raw error in a formatted pop-up': 'fn tell(error: Error) { send_notification("Shot", &format!("{error:#}")); }',
    'the raw error in a notice': 'fn tell(error: Error) { kit.notice(NoticeTone::Invalid, "Shot", Some(error.to_string())) }',
    'the raw error kept for the window': 'fn tell(&mut self, error: Error) { self.error = Some(error.to_string()); }',
    'the raw error as a message': 'fn tell(&mut self, error: Error) { self.message = Some(format!("{error}")); }',
    'the raw error on a page': 'fn tell(&mut self, error: Error) { self.fail(format!("{error:#}")); }',
    'the raw error as a reason': 'fn tell(error: Error) { could_not("save").because(error.to_string()) }',
    'the raw error as a refusal': 'fn tell(error: Error) { Refusal::new(format!("{error}")) }',
};

const FINE = {
    'the shared part': 'fn tell(&mut self, error: Error) { self.error = Some(could_not("save the hotkey").caused_by(&error)); }',
    'the shared words pinned in a constant': 'const FAILED: &str = "Could not do that. Try again.";',
    'a reason for people': 'fn tell() { could_not("open the folder").because("It no longer exists") }',
    'a log line': 'fn tell(error: Error) { log::warn!("failed to save: {error}"); }',
    'an error for the log': 'fn save() -> Result<()> { write().context("failed to write")?; bail!("failed to save") }',
    'an error built in a closure': 'fn save() -> Result<()> { write().with_context(|| { format!("failed to write {}", path) }) }',
    'a doctor check': 'fn check(error: Error) { DoctorCheckResult::fail("service", format!("The service is unavailable: {error}")) }',
    'a word that is a key': 'fn state() -> &str { "error" }',
    'a state that did not start': 'fn row() { div().child("Not connected") }',
    'test code': '#[cfg(test)]\nmod tests { const OLD: &str = "Install failed"; }',
};

for (const [name, body] of Object.entries({ ...BY_HAND, ...RAW })) {
    test('by hand: ' + name, () => {
        const found = findings(body);
        assert.strictEqual(found.length, 1, JSON.stringify(found));
        assert.strictEqual(found[0].rule, 'could-not');
    });
}

for (const [name, body] of Object.entries(FINE)) {
    test('fine: ' + name, () => assert.deepStrictEqual(findings(body), []));
}

test('a pop-up sent without a window is held too', () => {
    const daemon = 'plugins/fixture/src/daemon/mod.rs';
    const old = 'fn tell() { send_notification("Shot", "Recording failed"); }\n';
    assert.strictEqual(couldNotViolations(daemon, old).length, 1);
    assert.deepStrictEqual(couldNotViolations(daemon, 'fn tell() { println!("Recording failed"); }\n'), []);
    assert.deepStrictEqual(couldNotViolations(daemon, 'fn tell(&mut self) { send_notification("a", "b"); self.last_error = Some(error.to_string()); }\n'), []);
});

test('the owner, the command line and the doctor keep their own words', () => {
    const body = BY_HAND['failed to'];
    for (const relative of [OWNER, 'plugins/fixture/src/cli.rs', 'plugins/fixture/src/doctor/mod.rs']) {
        assert.deepStrictEqual(findings(body, relative), [], relative);
    }
});

test('a long text is read at once', () => {
    const started = Date.now();
    findings('const LONG: &str = "A' + ' x'.repeat(50000) + '";');
    assert.ok(Date.now() - started < 1000);
});

test('an edit that leaves words by hand in the file is denied', () => {
    const existing = source(BY_HAND['a noun that failed']);
    const count = found => found.filter(v => v.rule === 'could-not').length;
    assert.strictEqual(count(designViolations(WINDOW, existing, '/nowhere')), 1);
    assert.strictEqual(count(newViolations(WINDOW, existing, existing + 'fn other() {}\n', '/nowhere')), 1);
    assert.strictEqual(count(newViolations(WINDOW, existing, source(FINE['the shared part']), '/nowhere')), 0);
});
