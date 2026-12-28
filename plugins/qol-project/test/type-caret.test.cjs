'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { typeCaretViolations } = require('../bin/type-caret.cjs');
const { designViolations, newViolations } = require('../bin/qol-design-guard.cjs');

const WINDOW = 'plugins/fixture/src/ui/view.rs';
const FIELD = 'libs/gpui/src/text_edit/field.rs';
const SETTINGS = 'libs/gpui/src/settings_panel/components/text_field.rs';
const FILTER = 'plugins/fixture/src/ui/filter.rs';

const TREE = {
    [FIELD]: "impl<'a> TextFieldElement<'a> {\n    pub fn render<E: Styled + InteractiveElement>(self, on_caret: impl Fn(&TextPress, &mut Window, &mut App) + 'static, shell: impl FnOnce(Div) -> E) -> E {}\n}\npub fn typed_line<E: Styled>(text: impl Into<String>, on_caret: impl Fn(&TextPress, &mut Window, &mut App) + 'static, shell: impl FnOnce(Div) -> E) -> E {}\n",
    [SETTINGS]: 'impl SettingsTextField {\n    pub fn live(field: TextField, row: RowGround, kit: Kit, on_caret: impl Fn(&TextPress, &mut Window, &mut App) + \'static) -> Self {}\n}\n',
    [FILTER]: 'pub(super) fn render(field: &TextField, on_caret: impl Fn(&TextPress, &mut Window, &mut App) + \'static, window: &mut Window) -> AnyElement {}\n',
};

function root() {
    const made = fs.mkdtempSync(path.join(os.tmpdir(), 'type-caret-'));
    for (const [relative, content] of Object.entries(TREE)) {
        fs.mkdirSync(path.dirname(path.join(made, relative)), { recursive: true });
        fs.writeFileSync(path.join(made, relative), content);
    }
    return made;
}

const ROOT = root();
const source = body => `use gpui::*;\nuse qol_gpui::text_edit;\n${body}\n`;
const findings = (body, relative = WINDOW) => typeCaretViolations(relative, source(body), ROOT);

const REFUSED = {
    'a letter found by hand': 'fn draw() { field.on_mouse_down(MouseButton::Left, move |event, _, cx| { let index = shown.caret_at(x, measure); on_caret(index, cx); }) }',
    'a letter found from the shaped line': 'fn index(&self, x: Pixels) -> usize { self.line.closest_index_for_x(x) }',
    'a letter found from the layout': 'fn index(&self) -> usize { self.layout.index_for_position(point).unwrap_or(0) }',
    'a press that divides by the letter width': 'fn draw() { field.on_mouse_down(MouseButton::Left, cx.listener(|view, event: &MouseDownEvent, _, cx| { let at = event.position.x / advance; view.query.set_cursor(at as usize); })) }',
    'a click that places it': 'fn draw() { field.on_click(cx.listener(|view, event: &ClickEvent, _, cx| { view.edit.place_caret(count(event.position())); })) }',
    'a press that hands the position to a method': 'fn draw(&self) { field.on_mouse_down(MouseButton::Left, cx.listener(|view, event: &MouseDownEvent, _, cx| view.press_text(event.position, cx))) }\nfn press_text(&mut self, at: Point<Pixels>, cx: &mut Context<Self>) { self.field.place_caret(self.letter(at)); }',
    'a press by method name': 'fn draw(&self) { field.on_mouse_down(MouseButton::Left, cx.listener(|view, event: &MouseDownEvent, _, cx| { let y = event.position.y; view.place_text_cursor(line(y), 0, cx) })) }',
    'a handler that drops the letter': 'fn draw() { TextFieldElement::new(&field, 9, 8.0).render(|_, _, _| {}, |text| div().child(text)) }',
    'a named but dropped letter': 'fn draw() { TextFieldElement::new(&field, 9, 8.0).render(|_index, _, _| {}, |text| div().child(text)) }',
    'a listener that drops the letter': 'fn draw() { TextFieldElement::new(&field, 9, 8.0).render(cx.listener(|view, _: &TextPress, _, cx| cx.notify()), |text| div().child(text)) }',
    'a listener that never reads the letter': 'fn draw() { TextFieldElement::new(&field, 9, 8.0).render(cx.listener(|view, press: &TextPress, _, cx| cx.notify()), |text| div().child(text)) }',
    'a handler bound first': 'fn draw() { let on_caret = cx.listener(|view, _: &TextPress, _, cx| { cx.notify(); }); values.child(SettingsTextField::live(field, ground, kit, on_caret)) }',
    'a settings field that ignores it': 'fn draw() { values.child(SettingsTextField::live(self.field.clone(), ground, kit, |_, _, _| {})) }',
    'a plain line that ignores it': 'fn draw() { typed_line(line, |_, _, cx| cx.notify(), |text| div().child(text)) }',
    'a helper of the window that takes the handler': 'fn draw() { filter::render(field, |_, _, _| {}, window) }',
};

const FINE = {
    'the shared field': 'fn draw() { TextFieldElement::new(&field, 9, 8.0).render(cx.listener(|view, press: &TextPress, _, cx| { view.field.press_text(press); cx.notify(); }), |text| div().child(text)) }',
    'a handler bound first': 'fn draw() { let on_caret = cx.listener(move |this, press: &TextPress, _window, cx| { this.press_text(index, press, cx) }); field.render(on_caret, row) }',
    'a handler passed on': 'fn draw(on_caret: OnTextPress) { TextFieldElement::new(&field, 9, 8.0).render(on_caret, |text| div().child(text)) }',
    'the settings field': 'fn draw() { SettingsTextField::live(field, ground, kit, cx.listener(|view, press: &TextPress, _, cx| view.field.press_text(press))) }',
    'another render with two parts': 'fn draw() { view.render(window, cx); slider.render(|_, _| {}, field, cx) }',
    'a press that moves the list cursor': 'fn draw() { list.on_mouse_down(MouseButton::Left, cx.listener(|view, event: &MouseDownEvent, _, cx| { view.press = Some(event.position); view.browser.set_cursor(row); })) }',
    'a key that moves it': 'fn on_key(&mut self) { self.query.set_cursor(0); }',
    'a string that names it': 'fn draw() { div().child(".caret_at(") }',
    'test code': '#[cfg(test)]\nmod tests { fn index() { line.closest_index_for_x(x) } }',
};

test('a click in typed text that is placed by hand or dropped is refused', () => {
    for (const [name, body] of Object.entries(REFUSED)) {
        const found = findings(body);
        assert.strictEqual(found.length, 1, name);
        assert.strictEqual(found[0].rule, 'type-caret', name);
        assert.match(found[0].use, /press_text/, name);
    }
});

test('the shared field and presses on other things pass', () => {
    for (const [name, body] of Object.entries(FINE)) assert.deepStrictEqual(findings(body), [], name);
});

test('the field itself finds the letter', () => {
    assert.deepStrictEqual(findings(REFUSED['a letter found from the layout'], FIELD), []);
});

test('code that draws no window is left alone', () => {
    assert.deepStrictEqual(typeCaretViolations('tools/fixture/src/main.rs', 'fn at() { line.caret_at(4) }\n', ROOT), []);
});

test('the finding names the line', () => {
    assert.strictEqual(findings('fn draw() {\n    line\n        .closest_index_for_x(x)\n}')[0].line, 5);
});

test('an edit that leaves a hand-made click in the file is denied', () => {
    const existing = source(REFUSED['a letter found by hand']);
    const count = found => found.filter(v => v.rule === 'type-caret').length;
    assert.strictEqual(count(designViolations(WINDOW, existing, ROOT)), 1);
    assert.strictEqual(count(newViolations(WINDOW, existing, `${existing}fn other() {}\n`, ROOT)), 1);
    assert.strictEqual(count(newViolations(WINDOW, existing, source(FINE['the shared field']), ROOT)), 0);
});
