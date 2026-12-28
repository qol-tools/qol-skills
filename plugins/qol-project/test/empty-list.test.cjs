'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { OWNER, emptyListViolations, namesWhatIsMissing } = require('../bin/empty-list.cjs');
const { designViolations, newViolations } = require('../bin/qol-design-guard.cjs');

const WINDOW = 'plugins/fixture/src/ui/view.rs';
const findings = (body, relative = WINDOW) => emptyListViolations(relative, body + '\n');

const BY_HAND = {
    'nothing here': 'fn copy() { ("Nothing here yet", "Search to find devices nearby.") }',
    'nothing found': 'fn copy() { ("Nothing found", "Search again.") }',
    'nothing to pick': 'fn list() { div().child("Nothing to choose from") }',
    'none yet': 'fn row() { Row::new("Backups", "None yet. One is saved before sync.", None) }',
    'not yet': 'fn list() { div().child("No moves yet") }',
    'the place is empty': 'fn list() { div().child("This folder is empty") }',
    'a whole sentence': 'const EMPTY: &str = "No screen is connected";',
    'the right words by hand in a row': 'fn rows() { rows.push(Row::new("No paired phones", "Pair one", None)); }',
    'yet through the shared part': 'fn list() { kit.empty(no("moves yet"), None) }',
    'a full stop through the shared part': 'fn list() { kit.empty(qol_runtime::no("moves."), None) }',
    'a bare word for a count of zero': 'fn count_label(count: usize) -> String { match count { 0 => "Empty".to_string(), _ => format!("{count} items") } }',
    'none for a count of zero': 'fn count_label(count: usize) -> String { match count { 0 => "none".to_string(), _ => format!("{count} items") } }',
    'a bare word in a tag': 'fn row() { settings_tag("Empty", SettingsValueTone::Muted, ground, kit) }',
    'a bare word for a plugin list with no text': 'fn text() -> String { empty_message.clone().unwrap_or_else(|| "None".to_string()) }',
    'no said twice': 'fn list() { kit.empty(no("No moves"), None) }',
};

const FINE = {
    'the shared part': 'fn list() { kit.empty(no("sessions running"), Some("Sessions you start will appear here.".into())) }',
    'the shared part in a row': 'fn rows() { rows.push(Row::new(no("backups"), "One is saved before sync", None)); }',
    'a name in the detail of a row': 'fn rows() { rows.push(Row::new("Phones", "No phone answered", None)); }',
    'an empty text field': 'fn field() { SettingsTextField::new(text, true, ground, kit).placeholder("Empty") }',
    'nothing ticked on a choice row': 'fn word() -> String { if chosen.is_empty() { "none".to_string() } else { chosen.join(", ") } }',
    'a value that is none': 'fn attributes() -> String { "None".to_string() }',
    'a code that is zero': 'fn kind(code: u32) -> &str { match code { 10 => "none", _ => "some" } }',
    'a search that found nothing': 'fn list() { kit.nothing_matches(typed) }',
    'a refused action': 'fn undo() { Message::info("Nothing to undo", "") }',
    'an action with nothing left': 'fn run() { return Err("Nothing here is left to remove".into()); }',
    'a missing link': 'const OFFLINE: &str = "No connection to GitHub";',
    'terminal text': 'const NOTHING: &str = "No activity is saved yet.\\n";',
    'a log line': 'fn scan() { log::info!("Nothing found"); }',
    'an error': 'fn scan() -> Result<()> { bail!("No devices yet") }',
    'test code': '#[cfg(test)]\nmod tests { const OLD: &str = "No moves yet"; }',
};

for (const [name, body] of Object.entries(BY_HAND)) {
    test('by hand: ' + name, () => {
        const found = findings(body);
        assert.strictEqual(found.length, 1, JSON.stringify(found));
        assert.strictEqual(found[0].rule, 'empty-list');
    });
}

for (const [name, body] of Object.entries(FINE)) {
    test('fine: ' + name, () => assert.deepStrictEqual(findings(body), []));
}

test('a settings count goes through the shared label', () => {
    const body = 'fn tag() { settings_tag(format!("{} {}", values.len(), plural(values.len(), "item")), tone, ground, kit) }';
    assert.strictEqual(findings(body, 'libs/gpui/src/settings_panel/view/mod.rs').length, 1);
    assert.deepStrictEqual(findings(body), []);
    assert.deepStrictEqual(findings('fn tag() { settings_tag(count_label(values.len(), noun), tone, ground, kit) }', 'libs/gpui/src/settings_panel/view/mod.rs'), []);
});

test('the owner, the command line, the doctor and test files keep their own words', () => {
    const body = BY_HAND['not yet'];
    for (const relative of [OWNER, 'plugins/fixture/src/cli.rs', 'plugins/fixture/src/doctor/mod.rs', 'plugins/fixture/src/ui/model_tests.rs']) {
        assert.deepStrictEqual(findings(body, relative), [], relative);
    }
});

test('a plugin file names what is missing', () => {
    for (const text of ['No presets saved', 'No lights paired. Find lights to pair one.']) assert.ok(namesWhatIsMissing(text), text);
    for (const text of ['No presets saved.', 'No lights yet', 'Nothing here', 'Start an app to see it here.', 'No lights. Find one', '']) assert.ok(!namesWhatIsMissing(text), text);
});

test('an edit that leaves words by hand in the file is denied', () => {
    const existing = 'use gpui::*;\n' + BY_HAND['not yet'] + '\n';
    const count = found => found.filter(v => v.rule === 'empty-list').length;
    assert.strictEqual(count(designViolations(WINDOW, existing, '/nowhere')), 1);
    assert.strictEqual(count(newViolations(WINDOW, existing, existing + 'fn other() {}\n', '/nowhere')), 1);
    assert.strictEqual(count(newViolations(WINDOW, existing, 'use gpui::*;\n' + FINE['the shared part'] + '\n', '/nowhere')), 0);
});
