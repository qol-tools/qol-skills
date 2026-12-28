'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { typeSelectViolations } = require('../bin/type-select.cjs');
const { designViolations, newViolations } = require('../bin/qol-design-guard.cjs');

const WINDOW = 'plugins/fixture/src/ui/view.rs';
const FIELD = 'libs/gpui/src/text_edit/field.rs';
const SETTINGS = 'libs/gpui/src/settings_panel/components/text_field.rs';

const tree = event => ({
    [FIELD]: `impl<'a> TextFieldElement<'a> {\n    pub fn render<E: Styled + InteractiveElement>(self, on_press: impl Fn(&${event}, &mut Window, &mut App) + 'static, shell: impl FnOnce(Div) -> E) -> E {}\n}\npub fn typed_line<E: Styled>(text: impl Into<String>, on_press: impl Fn(&${event}, &mut Window, &mut App) + 'static, shell: impl FnOnce(Div) -> E) -> E {}\n`,
    [SETTINGS]: `impl SettingsTextField {\n    pub fn live(field: TextField, row: RowGround, kit: Kit, on_press: impl Fn(&${event}, &mut Window, &mut App) + 'static) -> Self {}\n}\n`,
});

function root(event) {
    const made = fs.mkdtempSync(path.join(os.tmpdir(), 'type-select-'));
    for (const [relative, content] of Object.entries(tree(event))) {
        fs.mkdirSync(path.dirname(path.join(made, relative)), { recursive: true });
        fs.writeFileSync(path.join(made, relative), content);
    }
    return made;
}

const NOW = root('TextPress');
const BEFORE = root('usize');
const source = body => `use gpui::*;\nuse qol_gpui::text_edit;\n${body}\n`;
const findings = (body, relative = WINDOW, at = NOW) => typeSelectViolations(relative, source(body), at);

const OLD = {
    'a field that places only the cursor': 'fn draw() { TextFieldElement::new(&field, 9, 8.0).render(cx.listener(|view, index: &usize, _, cx| { view.field.place_caret(*index); cx.notify(); }), |text| div().child(text)) }',
    'a handler bound first': 'fn draw() { let on_caret = cx.listener(move |this, column: &usize, _window, cx| { this.place_text_cursor(index, *column, cx) }); typed_line(line, on_caret, row) }',
    'a settings field': 'fn draw() { SettingsTextField::live(field, ground, kit, cx.listener(|view, index: &usize, _, cx| view.field.place_caret(*index))) }',
};

const REFUSED = {
    'a part that hears only the letter': 'fn filter(field: &TextField, on_caret: impl Fn(&usize, &mut Window, &mut App) + \'static) {}',
    'a type that hears only the letter': 'type Placed = Box<dyn Fn(&usize, &mut Window, &mut App)>;\nstruct Name { field: TextField }',
    'a handler that reads the press and drops it': 'fn draw() { typed_line(line, cx.listener(|view, press: &TextPress, _, cx| { if press.starts() { view.field.set_cursor(0); } }), |text| div().child(text)) }',
    'a double click by hand': 'fn draw() { row.on_mouse_down(MouseButton::Left, cx.listener(|view, event: &MouseDownEvent, _, cx| { if event.click_count == 2 { view.query.select_all(); } })) }',
    'a double click in a method': 'fn draw() { row.on_mouse_down(MouseButton::Left, cx.listener(Self::pressed)) }\nfn pressed(&mut self, event: &MouseDownEvent, _: &mut Window, cx: &mut Context<Self>) { if event.click_count == 2 { self.take_word(); } }\nfn take_word(&mut self) { self.field.select_all(); }',
    'a drag by hand': 'fn draw() { row.on_mouse_move(cx.listener(|view, event: &MouseMoveEvent, _, cx| { if event.dragging() { view.field.move_right(true, Span::Char); } })) }',
    'a drag heard by the window': 'fn paint() { window.on_mouse_event(move |event: &MouseMoveEvent, _, _, cx| { let at = event.position; view.update(cx, |view, _| view.edit.move_left(true, Span::Char)); }) }',
    'a shift click by hand': 'fn draw() { row.on_click(cx.listener(|view, event: &ClickEvent, _, cx| { view.word.move_end(event.modifiers().shift); })) }',
};

const FINE = {
    'the press handed on': 'fn draw() { TextFieldElement::new(&field, 9, 8.0).render(cx.listener(|view, press: &TextPress, _, cx| { view.field.press_text(press); cx.notify(); }), |text| div().child(text)) }',
    'the press handed on with its line': 'fn draw() { let on_press = cx.listener(move |this, press: &TextPress, _window, cx| { this.press_text(index, press, cx) }); typed_line(line, on_press, row) }',
    'a press that also opens the filter': 'fn draw() { SettingsTextField::live(field, ground, kit, cx.listener(|this, press: &TextPress, _, cx| { this.open |= press.starts(); this.filter.press_text(press); })) }',
    'a handler passed on': 'fn draw(on_press: OnTextPress) { TextFieldElement::new(&field, 9, 8.0).render(on_press, |text| div().child(text)) }',
    'a click that starts typing with the text selected': 'fn draw() { row.on_click(cx.listener(|view, _, _, cx| view.begin(cx))) }\nfn begin(&mut self, cx: &mut Context<Self>) { self.field.select_all(); }',
    'a double click that opens a row': 'fn draw() { row.on_click(cx.listener(|view, event: &ClickEvent, _, cx| { if event.click_count() == 2 { view.open(cx); } })) }',
    'rows chosen by a drag': 'fn draw() { list.on_mouse_move(cx.listener(|view, event: &MouseMoveEvent, _, cx| { if event.dragging() { view.browser.select_all(); } })) }',
    'a key that selects': 'fn on_key(&mut self, event: &KeyDownEvent) { self.query.move_left(event.modifiers.shift, Span::Char); }',
    'test code': '#[cfg(test)]\nmod tests { fn draw(on: impl Fn(&usize, &mut Window, &mut App)) {} }',
};

test('a text box that hears only the clicked letter is refused', () => {
    for (const [name, body] of Object.entries(OLD)) {
        const found = findings(body, WINDOW, BEFORE);
        assert.strictEqual(found.length, 1, name);
        assert.strictEqual(found[0].rule, 'type-select', name);
        assert.match(found[0].use, /press_text/, name);
    }
    assert.strictEqual(typeSelectViolations(FIELD, tree('usize')[FIELD], BEFORE).length, 2);
});

test('selecting typed text by hand from the mouse is refused', () => {
    for (const [name, body] of Object.entries(REFUSED)) {
        const found = findings(body);
        assert.strictEqual(found.length, 1, name);
        assert.strictEqual(found[0].rule, 'type-select', name);
    }
});

test('the shared press, keys and rows pass', () => {
    for (const [name, body] of Object.entries(FINE)) assert.deepStrictEqual(findings(body), [], name);
    assert.deepStrictEqual(typeSelectViolations(FIELD, tree('TextPress')[FIELD], NOW), []);
});

test('a list part that hands on a row number is left alone', () => {
    const list = 'use gpui::*;\nfn tiles(on_pick: impl Fn(&usize, &mut Window, &mut App) + \'static) {}\n';
    assert.deepStrictEqual(typeSelectViolations(WINDOW, list, NOW), []);
});

test('an edit that leaves a hand-made selection in the file is denied', () => {
    const existing = source(REFUSED['a double click by hand']);
    const count = found => found.filter(v => v.rule === 'type-select').length;
    assert.strictEqual(count(designViolations(WINDOW, existing, NOW)), 1);
    assert.strictEqual(count(newViolations(WINDOW, existing, `${existing}fn other() {}\n`, NOW)), 1);
    assert.strictEqual(count(newViolations(WINDOW, existing, source(FINE['the press handed on']), NOW)), 0);
});
