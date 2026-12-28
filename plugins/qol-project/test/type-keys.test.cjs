'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { typeKeysViolations } = require('../bin/type-keys.cjs');
const { designViolations, newViolations } = require('../bin/qol-design-guard.cjs');

const WINDOW = 'plugins/fixture/src/ui/view.rs';
const FIELD = 'libs/gpui/src/text_edit/field.rs';

const source = body => `use gpui::*;\nuse qol_gpui::text_edit;\n${body}\n`;
const findings = (body, relative = WINDOW) => typeKeysViolations(relative, source(body));

const REFUSED = {
    'a backspace by hand': 'fn on_key(&mut self, ev: &KeyDownEvent) { self.query.backspace(Span::Char); }',
    'a caret moved by hand': 'fn on_key(&mut self, ev: &KeyDownEvent) { self.query.move_left(shift, span); }',
    'an edit in a helper that hears no key': 'fn drop_word(&mut self) { self.query.delete_forward(Span::Word); }',
    'a cut by hand': 'fn cut(&mut self, cx: &mut Context<Self>) { let text = self.state.query.cut_selection(); }',
    'a paste by hand': 'fn paste(&mut self, text: &str) { self.query.paste(text); }',
    'text put in by hand': 'fn type_into(edit: &mut Edit, typed: &str) { edit.field.insert_str(typed); }',
    'an undo by hand': 'struct View { query: TextField }\nfn undo(&mut self) { self.query.undo(); }',
    'a string typed into': 'struct View { query: String }\nfn on_key(&mut self, ev: &KeyDownEvent) { self.query.push_str(&ev.keystroke.key); }',
    'a string erased': 'struct View { query: String }\nfn on_key(&mut self, ev: &KeyDownEvent) { self.query.pop(); }',
    'a backspace arm of its own': 'fn intent(key: &str, key_char: Option<&str>) -> Option<Intent> { match key { "backspace" => Some(Intent::Erase), _ => None } }',
    'a delete arm in a list': 'fn number_key(key: &str, key_char: Option<&str>) -> Option<Key> { match key { "backspace" | "delete" => Some(Key::Erase), _ => None } }',
    'a compared key': 'fn type_key(edit: &mut NumberEdit, key: &str) { if key == "backspace" { edit.erase(); } }',
};

const FINE = {
    'the shared keys': 'fn on_key(&mut self, ev: &KeyDownEvent, cx: &mut Context<Self>) { match text_edit::apply_edit_key(&mut self.query, &ev.keystroke, cx) { EditKey::Changed => self.refilter(), EditKey::Handled | EditKey::Ignored => {} } }',
    'a line joined before the shared keys': 'fn on_key(&mut self, ev: &KeyDownEvent, cx: &mut Context<Self>) { if key == "backspace" && self.text.join_previous() { return; } text_edit::apply_edit_key(&mut self.field, &ev.keystroke, cx); }',
    'a row removed with delete': 'fn on_key(&mut self, ev: &KeyDownEvent) { match key { "delete" => self.remove_row(), _ => {} } }',
    'a list of keys that are not text': 'fn seed(key: &str, key_char: Option<&str>) -> bool { !matches!(key, "enter" | "backspace" | "delete") }',
    'files pasted': 'fn paste_files(&mut self) { self.browser.paste(); }',
    'text put in at a place': 'fn shorten(text: &mut String) { text.insert_str(0, "..."); }',
    'a drawing undone': 'struct View { drawing: Drawing }\nfn undo(&mut self) { self.drawing.undo(); }',
    'a string built without a key': 'struct View { line: String }\nfn build(&mut self) { self.line.push_str("a"); }',
    'test code': '#[cfg(test)]\nmod tests { fn typed(field: &mut TextField) { field.insert_str("ab"); field.backspace(Span::Char); } }',
};

test('editing typed text by hand is refused', () => {
    for (const [name, body] of Object.entries(REFUSED)) {
        const found = findings(body);
        assert.strictEqual(found.length, 1, name);
        assert.strictEqual(found[0].rule, 'type-keys', name);
        assert.match(found[0].use, /apply_edit_key/, name);
    }
});

test('the shared keys and keys that edit no text pass', () => {
    for (const [name, body] of Object.entries(FINE)) assert.deepStrictEqual(findings(body), [], name);
    assert.deepStrictEqual(findings(REFUSED['a backspace by hand'], FIELD), []);
});

test('an edit that leaves a hand-made key in the file is denied', () => {
    const existing = source(REFUSED['a backspace by hand']);
    const count = found => found.filter(v => v.rule === 'type-keys').length;
    assert.strictEqual(count(designViolations(WINDOW, existing, '/nowhere')), 1);
    assert.strictEqual(count(newViolations(WINDOW, existing, `${existing}fn other() {}\n`, '/nowhere')), 1);
    assert.strictEqual(count(newViolations(WINDOW, existing, source(FINE['the shared keys']), '/nowhere')), 0);
});
