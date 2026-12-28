'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { OWNER, listKeysViolations } = require('../bin/list-keys.cjs');
const { designViolations, newViolations } = require('../bin/qol-design-guard.cjs');

const WINDOW = 'plugins/fixture/src/ui/view.rs';

const source = body => `use gpui::*;\nuse qol_gpui::list_keys::{self, ListStep};\n${body}\n`;
const findings = (body, relative = WINDOW) => listKeysViolations(relative, source(body));

const table = keys => `const KEYS: &[Binding<Command>] = &[Binding { id: "move", keys: ${keys}, command: Some(Command::Step) }];`;

const REFUSED = {
    'an up arm': 'fn on_key(&mut self, key: &str) { match key { "up" => self.previous(), _ => {} } }',
    'an arm with a letter beside it': 'fn on_key(&mut self, key: &str) { match key { "down" | "j" => self.next(), _ => {} } }',
    'a page arm': 'fn on_key(&mut self, key: &str) { match key { "pagedown" => self.jump(8), _ => {} } }',
    'an arm with a condition of its own': 'fn on_key(&mut self, key: &str) { match key { "up" if self.open => self.previous(), _ => {} } }',
    'a compared key': 'fn on_key(&mut self, key: &str) { if key == "down" { self.next(); } }',
    'a compared key the other way of asking': 'fn on_key(&mut self, key: &str) { if key != "up" { return; } self.previous(); }',
    'a key asked with matches': 'fn moves(key: &str) -> bool { matches!(key, "up" | "k") }',
    'a key bound by hand': table('&["Up"]'),
    'a page key bound by hand': table('&["PageDown"]'),
    'a key constant asked by hand': 'fn on_key(&mut self, stroke: &Keystroke) { if Key::UP.matches(stroke) { self.previous(); } }',
    'a step named by hand': 'fn next(&mut self) { self.selected = ListStep::Down.along(self.rows.len(), self.selected, 1); }',
};

const FINE = {
    'the shared step': 'fn on_key(&mut self, stroke: &Keystroke) { if let Some(step) = ListStep::of(stroke) { self.selected = step.along(self.rows.len(), self.selected, self.page()); } }',
    'the shared table': table('list_keys::ALL'),
    'the shared table beside a text': table('list_keys::BESIDE_TEXT'),
    'other keys bound': table('&["Left", "Enter"]'),
    'other keys heard': 'fn on_key(&mut self, key: &str) { match key { "left" => self.close(), "enter" => self.open(), _ => {} } }',
    'a chord on an arrow': 'fn on_key(&mut self, key: &str, secondary: bool) { match key { "up" if secondary => self.go_to_parent(), _ => {} } }',
    'a direction that is no key': 'fn place(&self) -> &str { "up" }',
    'test code': '#[cfg(test)]\nmod tests { fn press(view: &mut View) { if key == "down" { view.step(ListStep::Down); } } }',
};

test('a list that reads its own keys is refused', () => {
    for (const [name, body] of Object.entries(REFUSED)) {
        const found = findings(body);
        assert.strictEqual(found.length, 1, name);
        assert.strictEqual(found[0].rule, 'list-keys', name);
        assert.match(found[0].use, /list_keys::ALL/, name);
    }
});

test('the shared keys and keys that move no list pass', () => {
    for (const [name, body] of Object.entries(FINE)) assert.deepStrictEqual(findings(body), [], name);
});

test('the owner and what is no list keep their own keys', () => {
    const own = REFUSED['an up arm'];
    assert.deepStrictEqual(findings(own, OWNER), []);
    assert.deepStrictEqual(findings(own, 'plugins/alt-tab/src/app/keys.rs'), []);
    assert.strictEqual(findings(own, 'plugins/alt-tab/src/app/view.rs').length, 1);
});

test('one listed row of a table may keep its arrows, its neighbours may not', () => {
    const file = 'plugins/launcher/src/ui/keys.rs';
    const row = id => table('&["Up"]').replace('"move"', `"${id}"`);
    assert.deepStrictEqual(findings(row('scroll_up'), file), []);
    assert.strictEqual(findings(row('move'), file).length, 1);
});

test('an edit that leaves a hand-made list key in the file is denied', () => {
    const existing = source(REFUSED['an up arm']);
    const count = found => found.filter(v => v.rule === 'list-keys').length;
    assert.strictEqual(count(designViolations(WINDOW, existing, '/nowhere')), 1);
    assert.strictEqual(count(newViolations(WINDOW, existing, `${existing}fn other() {}\n`, '/nowhere')), 1);
    assert.strictEqual(count(newViolations(WINDOW, existing, source(FINE['the shared step']), '/nowhere')), 0);
});
