'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DRAGS, typePointerViolations } = require('../bin/type-pointer.cjs');
const { designViolations, newViolations } = require('../bin/qol-design-guard.cjs');

const WINDOW = 'plugins/fixture/src/ui/view.rs';
const OWNER = 'libs/gpui/src/kit.rs';
const FIELD = 'libs/gpui/src/text_edit/field.rs';
const source = body => `use gpui::*;\nuse qol_gpui::kit;\n${body}\n`;
const findings = (body, relative = WINDOW) => typePointerViolations(relative, source(body));
const root = () => fs.mkdtempSync(path.join(os.tmpdir(), 'type-pointer-'));

const REFUSED = {
    'a field with the arrow': 'fn draw() { div().child(TextFieldElement::new(&field, 9, 8.0).render()) }',
    'a fitted field with the arrow': 'fn draw() { div().child(TextFieldElement :: fit(&field, 9.0, 8.0).render()) }',
    'the bare cursor bar': 'fn draw() { div().child(text).child(text_edit::caret_bar()) }',
    'an underscore for a cursor': 'fn draw() { div().child(format!("{}_", field.text())) }',
    'a named underscore': 'fn draw() { div().child(format!("{text}_")) }',
    'a bar letter for a cursor': 'fn draw() { div().child(format!("{}|", field.text())) }',
    'the pointer by its method': 'fn draw() { div().cursor_text() }',
    'the pointer by its name': 'fn draw() { div().cursor(CursorStyle::IBeam) }',
    'the pointer by its full path': 'fn draw() { div().cursor(gpui::CursorStyle::IBeam) }',
    'the pointer from an import': 'use gpui::CursorStyle::IBeam;',
    'a helper that one caller leaves bare': 'fn text() -> Div { TextFieldElement::new(&field, 9, 8.0).render() }\nfn draw() { kit.typable(div().child(text())) }\nfn other() { div().child(text()) }',
    'a field beside another function that is right': 'fn draw() { div().child(TextFieldElement::new(&field, 9, 8.0).render()) }\nfn other() { kit.typable(div()) }',
};

const FINE = {
    'the kit pointer around the field': 'fn draw() { kit.typable(div()).child(TextFieldElement::new(&field, 9, 8.0).render()) }',
    'a helper whose callers all wrap it': 'fn text() -> Div { TextFieldElement::new(&field, 9, 8.0).render() }\nfn draw() { kit.typable(div().child(text())) }',
    'a helper two calls down': 'fn text() -> Div { TextFieldElement::new(&field, 9, 8.0).render() }\nfn line() -> Div { div().child(text()) }\nfn draw() { kit.typable(line()) }',
    'the settings field': 'fn draw() { values.child(SettingsTextField::live(field, ground, kit)) }',
    'an import of the field': 'use qol_gpui::text_edit::TextFieldElement;',
    'another pointer': 'fn draw() { div().cursor(CursorStyle::Crosshair) }',
    'a name with an underscore inside': 'fn key() -> String { format!("{}_{}", a, b) }',
    'a string that names it': 'fn draw() { div().child(".cursor_text(") }',
    'test code': '#[cfg(test)]\nmod tests { fn draw() { TextFieldElement::new(&field, 9, 8.0) } }',
};

test('text that is typed without the text pointer is refused', () => {
    for (const [name, body] of Object.entries(REFUSED)) {
        const found = findings(body);
        assert.strictEqual(found.length, 1, name);
        assert.strictEqual(found[0].rule, 'type-pointer', name);
        assert.match(found[0].use, /kit\.typable/, name);
    }
});

test('fields inside the kit pointer and other uses of the words pass', () => {
    for (const [name, body] of Object.entries(FINE)) assert.deepStrictEqual(findings(body), [], name);
});

test('the kit sets the pointer and the field draws the cursor', () => {
    assert.deepStrictEqual(findings(REFUSED['the pointer by its name'], OWNER), []);
    assert.deepStrictEqual(findings(REFUSED['the bare cursor bar'], FIELD), []);
    assert.strictEqual(findings(REFUSED['the pointer by its name'], FIELD).length, 1);
});

test('only the listed drag controls type under another pointer', () => {
    for (const area of DRAGS) {
        assert.ok(area.why.length > 0);
        assert.deepStrictEqual(findings(REFUSED['the bare cursor bar'], area.path), []);
        assert.strictEqual(findings(REFUSED['the pointer by its method'], area.path).length, 1);
    }
});

test('code that draws no window is left alone', () => {
    assert.deepStrictEqual(typePointerViolations('tools/fixture/src/main.rs', 'fn draft() -> String { format!("{draft}_") }\n'), []);
});

test('the finding names the line of the field', () => {
    assert.strictEqual(findings('fn draw() {\n    div()\n        .child(TextFieldElement::new(&field, 9, 8.0))\n}')[0].line, 5);
});

test('an edit that leaves a bare field in the file is denied', () => {
    const existing = source(REFUSED['a field with the arrow']);
    const count = after => newViolations(WINDOW, existing, after, root()).filter(v => v.rule === 'type-pointer').length;
    assert.strictEqual(designViolations(WINDOW, existing, root()).filter(v => v.rule === 'type-pointer').length, 1);
    assert.strictEqual(count(`${existing}fn other() {}\n`), 1);
    assert.strictEqual(count(source(FINE['the kit pointer around the field'])), 0);
});
