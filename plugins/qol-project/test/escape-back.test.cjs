'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { FIELD_OWNER, escapeBackViolations } = require('../bin/escape-back.cjs');
const { designViolations, newViolations } = require('../bin/qol-design-guard.cjs');

const WINDOW = 'plugins/fixture/src/ui/view.rs';

const source = body => `use gpui::*;\nuse qol_gpui::text_edit::TextField;\n${body}\n`;
const findings = (body, relative = WINDOW, root) => escapeBackViolations(relative, source(body), root);
const row = (keys, action) => `const KEYS: &[Binding<Command>] = &[Binding { id: "leave", action: Some(${action}), keys: ${keys}, when: |_| true }];`;

const KEPT = {
    'one arm for Enter and Escape': 'fn intent(key: &str) -> Option<Intent> { match key { "enter" | "return" | "escape" => Some(Intent::Close), _ => None } }',
    'one arm with Escape first': 'fn on_key(&mut self, key: &str) { match key { "escape" | "enter" => self.close(), _ => {} } }',
    'an arm that commits': 'fn on_key(&mut self, key: &str) { match key { "escape" => self.commit_edit(), _ => {} } }',
    'an arm that names a kept change': 'fn intent(key: &str) -> Option<Intent> { match key { "esc" => Some(Intent::Commit), _ => None } }',
    'an arm with a condition of its own': 'fn on_key(&mut self, key: &str) { match key { "escape" if self.changed == true => { self.save(); self.close(); } _ => {} } }',
    'an arm of a pair': 'fn on_key(&mut self, key: &str, open: bool) { match (key, open) { ("escape", true) => self.apply(), _ => {} } }',
    'a compared key': 'fn on_key(&mut self, key: &str) { if key == "escape" && self.open { self.finish(cx); return; } }',
    'keys asked together': 'fn on_key(&mut self, key: &str) { if matches!(key, "enter" | "escape") { self.close(); } }',
    'keys asked together in a question of its own': 'fn done(key: &str) -> bool { matches!(key, "enter" | "escape") }',
    'a key constant asked by hand': 'fn on_key(&mut self, stroke: &Keystroke) { if Key::ESC.matches(stroke) { self.persist(); } }',
    'a table row that keeps': row('&["Escape"]', 'Command::KeepColor'),
    'a table row with both keys': row('&["Enter", "Escape"]', 'Command::Close'),
};

const FINE = {
    'an arm that goes back': 'fn on_key(&mut self, key: &str) { match key { "enter" => self.commit(), "escape" => self.put_back(), _ => {} } }',
    'an arm that ends with nothing': 'fn on_key(&mut self, key: &str) { match key { "escape" | "esc" => self.finish(None, window, cx), _ => {} } }',
    'a table row that goes back': row('&["Escape"]', 'ChooseCommand::Back'),
    'a table row that closes on two keys': row('&["Escape", "Space"]', 'Command::CloseSheet'),
    'a table row that drops a pick': row('&["Escape"]', 'Command::Deselect'),
    'a list of keys that type nothing': 'fn seed(key: &str) -> Option<String> { if matches!(key, "enter" | "escape" | "tab" | "up") { return None; } self.keep(key) }',
    'an arm that only says no': 'fn told(key: &str) -> bool { match key { "enter" | "escape" => false, _ => true } }',
    'test code': '#[cfg(test)]\nmod tests { fn press(key: &str) { if key == "escape" { save(); } } }',
};

test('Escape that keeps a change is refused', () => {
    for (const [name, body] of Object.entries(KEPT)) {
        const found = findings(body);
        assert.strictEqual(found.length, 1, name);
        assert.strictEqual(found[0].rule, 'escape-back', name);
        assert.match(found[0].use, /takes one step back/, name);
    }
});

test('Escape that goes back passes', () => {
    for (const [name, body] of Object.entries(FINE)) assert.deepStrictEqual(findings(body), [], name);
});

const holder = (field, body) => `struct View { ${field} }\nimpl View { ${body} }`;

test('a typed search is cleared through the shared step', () => {
    for (const field of ['query: TextField', 'filter: text_edit::TextField', 'search: Option<TextField>']) {
        const found = findings(holder(field, 'fn leave(&mut self) { self.query.clear(); cx.quit(); }'));
        assert.strictEqual(found.length, 1, field);
        assert.match(found[0].use, /TextField::step_back/, field);
    }
    const cleared = {
        'query: TextField': 'fn leave(&mut self) { if self.query.step_back() { return; } cx.quit(); }',
        'search: Option<TextField>': 'fn leave(&mut self) -> bool { self.search.take().is_some() }',
        'name: TextField': 'fn leave(&mut self) { cx.quit(); }',
    };
    for (const [field, body] of Object.entries(cleared)) assert.deepStrictEqual(findings(holder(field, body)), [], field);
    assert.deepStrictEqual(findings('fn draw(filter: TextField) {}'), []);
});

test('the step may sit in another file of the same crate', t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'escape-back-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const state = holder('query: TextField', '');
    const beside = path.join(root, 'plugins/fixture/src/ui/input.rs');
    fs.mkdirSync(path.dirname(beside), { recursive: true });
    fs.writeFileSync(beside, 'fn other() {}');
    assert.strictEqual(findings(state, WINDOW, root).length, 1);
    fs.writeFileSync(beside, 'fn leave(&mut self) -> bool { self.query.step_back() }');
    assert.deepStrictEqual(findings(state, WINDOW, root), []);
});

test('a link that leads nowhere is skipped', t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'escape-back-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const folder = path.join(root, 'plugins/fixture/src/ui');
    fs.mkdirSync(folder, { recursive: true });
    fs.symlinkSync(path.join(root, 'gone.rs'), path.join(folder, 'link.rs'));
    assert.strictEqual(findings(holder('query: TextField', ''), WINDOW, root).length, 1);
});

test('a long condition with no arrow is read at once', () => {
    const started = Date.now();
    findings(`fn on_key(key: &str) { match key { "escape" if ${'a=='.repeat(28)}`);
    assert.ok(Date.now() - started < 1000);
});

test('the field itself is the owner', () => {
    assert.deepStrictEqual(findings(holder('query: TextField', ''), FIELD_OWNER), []);
});

test('an edit that leaves a keeping Escape in the file is denied', () => {
    const existing = source(KEPT['an arm that commits']);
    const count = found => found.filter(v => v.rule === 'escape-back').length;
    assert.strictEqual(count(designViolations(WINDOW, existing, '/nowhere')), 1);
    assert.strictEqual(count(newViolations(WINDOW, existing, `${existing}fn other() {}\n`, '/nowhere')), 1);
    assert.strictEqual(count(newViolations(WINDOW, existing, source(FINE['an arm that goes back']), '/nowhere')), 0);
});
