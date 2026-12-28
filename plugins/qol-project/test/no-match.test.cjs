'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { OWNER, noMatchViolations } = require('../bin/no-match.cjs');
const { designViolations, newViolations } = require('../bin/qol-design-guard.cjs');

const WINDOW = 'plugins/fixture/src/ui/view.rs';
const LIST = 'plugins/fixture/src/ui/list.rs';

const source = body => 'use gpui::*;\n' + body + '\n';
const findings = (body, relative = WINDOW, root = '/nowhere') => noMatchViolations(relative, source(body), root);

function workspace(files) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'no-match-'));
    for (const [relative, text] of Object.entries(files)) {
        fs.mkdirSync(path.join(root, path.dirname(relative)), { recursive: true });
        fs.writeFileSync(path.join(root, relative), text);
    }
    return root;
}

const BY_HAND = {
    'a sentence of its own': 'fn list() { kit.empty(format!("No apps match \\"{}\\"", typed), None) }',
    'the right words by hand': 'fn list() { kit.empty(format!("Nothing matches \\u{201c}{typed}\\u{201d}"), None) }',
    'no results': 'const NONE: &str = "No results";',
    'zero hits': 'fn list() { div().child("0 hits") }',
    'nothing found for the word': 'fn list() { div().child(format!("Nothing found for {typed}")) }',
    'nothing about it': 'fn list() { kit.empty("Nothing in memory about this.", None) }',
    'no matching rows': 'fn list() { div().child("No matching sessions") }',
};

const SILENT = {
    'a placeholder method': 'fn field() { TextFieldElement::new(f, 1, 1.0).placeholder("Search installed apps").render(press, shell) }',
    'a placeholder field': 'fn field() { Field { placeholder: Some("Filter names") } }',
    'a placeholder function': 'fn search_placeholder(mode: Mode) -> &str { match mode { Mode::Apps => "Search", Mode::Files => "Search files" } }',
    'a filter drawn by a helper': 'fn band() { filter::render(field, "Filter names", on_press, window) }',
};

const FINE = {
    'the shared part': 'fn list() { kit.nothing_matches(typed) }',
    'a list with nothing in it': 'fn list() { kit.empty("This folder is empty", None) }',
    'no apps at all': 'fn list() { kit.empty("No installed apps found", None) }',
    'a scan that ended': 'fn list() { kit.empty("Nothing found", None) }',
    'an error': 'fn pick() -> Result<()> { bail!("no display matches {selector}") }',
    'a log line': 'fn pick() { log::warn!("no window matches {id}"); }',
    'another text field': 'fn field() { TextFieldElement::new(f, 1, 1.0).placeholder("New name").render(press, shell) }',
    'a button that searches': 'fn lead() { row("Search nearby") }',
    'test code': '#[cfg(test)]\nmod tests { const NONE: &str = "No results"; }',
};

for (const [name, body] of Object.entries({ ...BY_HAND, ...SILENT })) {
    test('by hand: ' + name, () => {
        const found = findings(body);
        assert.strictEqual(found.length, 1, JSON.stringify(found));
        assert.strictEqual(found[0].rule, 'no-match');
    });
}

for (const [name, body] of Object.entries(FINE)) {
    test('fine: ' + name, () => assert.deepStrictEqual(findings(body), []));
}

test('a search field passes when its window says so in a file beside it', () => {
    const field = SILENT['a placeholder method'];
    const says = workspace({ [LIST]: source(FINE['the shared part']) });
    assert.deepStrictEqual(findings(field, WINDOW, says), []);
    const onlyTested = workspace({ [LIST]: source('#[cfg(test)]\nmod tests { fn list() { kit.nothing_matches(typed) } }') });
    assert.strictEqual(findings(field, WINDOW, onlyTested).length, 1);
    const another = workspace({ 'plugins/other/src/ui/list.rs': source(FINE['the shared part']) });
    assert.strictEqual(findings(field, WINDOW, another).length, 1);
});

test('the shared part does not speak for the windows beside it', () => {
    const root = workspace({ [OWNER]: source('pub fn nothing_matches(typed: &str) {}') });
    assert.strictEqual(findings(SILENT['a placeholder method'], 'libs/gpui/src/settings_panel/components/field.rs', root).length, 1);
    assert.deepStrictEqual(findings(BY_HAND['the right words by hand'], OWNER), []);
});

test('text outside a window stays free', () => {
    assert.deepStrictEqual(noMatchViolations('plugins/fixture/src/daemon/mod.rs', 'const NONE: &str = "No results";\n', '/nowhere'), []);
});

test('a long text is read at once', () => {
    const started = Date.now();
    findings('const NONE: &str = "No ' + 'x '.repeat(50000) + '";');
    assert.ok(Date.now() - started < 1000);
});

test('an edit that leaves words by hand in the file is denied', () => {
    const existing = source(BY_HAND['a sentence of its own']);
    const count = found => found.filter(v => v.rule === 'no-match').length;
    assert.strictEqual(count(designViolations(WINDOW, existing, '/nowhere')), 1);
    assert.strictEqual(count(newViolations(WINDOW, existing, existing + 'fn other() {}\n', '/nowhere')), 1);
    assert.strictEqual(count(newViolations(WINDOW, existing, source(FINE['the shared part']), '/nowhere')), 0);
});
