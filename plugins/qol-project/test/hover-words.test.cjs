'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { WAKES, WATCHES, hoverViolations } = require('../bin/hover-words.cjs');
const { designViolations, newViolations } = require('../bin/qol-design-guard.cjs');

const WINDOW = 'plugins/fixture/src/ui/view.rs';
const OWNER = 'libs/gpui/src/kit.rs';
const source = body => `use gpui::*;\nuse qol_gpui::kit;\n${body}\n`;
const findings = (body, relative = WINDOW) => hoverViolations(relative, source(body));
const root = () => fs.mkdtempSync(path.join(os.tmpdir(), 'hover-words-'));

const REFUSED = {
    'a box on hover': 'fn draw() { div().hover(|style| style.bg(lift)) }',
    'words lit by hand': 'fn draw() { div().hover(|style| style.text_color(ink)) }',
    'a hover from a group': 'fn draw() { div().group_hover("row", |style| style.opacity(1.0)) }',
    'spaces and lines in the call': 'fn draw() { div()\n    . hover (move |style| style) }',
    'the call by its trait': 'fn draw() { InteractiveElement::hover(div(), |style| style.bg(lift)) }',
    'its own lit colours': 'fn draw() { div().relight(tones) }',
    'a hover kept in state': 'fn draw() { div().id("a").on_hover(cx.listener(|view, over: &bool, _, cx| view.over = *over)) }',
};

const FINE = {
    'the kit press': 'fn draw() { kit.pointable(div().bg(fill)).child(label) }',
    'the kit light': 'fn draw() { kit.lit(div()).child(label) }',
    'a field named hover': 'fn draw() { let zone = self.hover.as_ref(); }',
    'a function that asks about the pointer': 'fn draw() { let over = view.hovered(zone); }',
    'a remark that names it': 'fn draw() { /* div().hover(|style| style.bg(lift)) */ div() }',
    'a string that names it': 'fn draw() { div().child(".hover(") }',
    'test code': '#[cfg(test)]\nmod tests { fn draw() { div().hover(|style| style.bg(lift)) } }',
};

test('a hover styled outside the kit is refused, whatever it changes', () => {
    for (const [name, body] of Object.entries(REFUSED)) {
        const found = findings(body);
        assert.strictEqual(found.length, 1, name);
        assert.strictEqual(found[0].rule, 'hover', name);
        assert.match(found[0].use, /kit\.pointable/, name);
    }
});

test('the kit parts and other uses of the word pass', () => {
    for (const [name, body] of Object.entries(FINE)) assert.deepStrictEqual(findings(body), [], name);
});

test('the kit itself may light words and nothing else', () => {
    assert.deepStrictEqual(findings('fn lit() { element.relight(Vec::new()).hover(move |style| style.relight(tones)) }', OWNER), []);
    for (const style of ['style.bg(lift)', 'style.shadow(cast)', 'style.relight(tones).bg(lift)', 'style.relight(tones).border_color(edge)', 'style.opacity(1.0)']) {
        assert.strictEqual(findings(`fn lit() { element.hover(move |style| ${style}) }`, OWNER).length, 1, style);
    }
});

test('a listed picture may wake with its row and never grows a box', () => {
    for (const area of WAKES) {
        assert.ok(area.why.length > 0);
        assert.deepStrictEqual(findings('fn draw() { div().group_hover(ROW, |style| style.opacity(1.0)) }', area.path), []);
        assert.strictEqual(findings('fn draw() { div().group_hover(ROW, |style| style.bg(lift)) }', area.path).length, 1);
        assert.strictEqual(findings('fn draw() { div().group_hover(ROW, |mut style| { style.background = Some(fill); style }) }', area.path).length, 1);
    }
});

test('only the listed files follow the pointer themselves', () => {
    for (const area of WATCHES) {
        assert.ok(area.why.length > 0);
        assert.deepStrictEqual(findings(REFUSED['a hover kept in state'], area.path), []);
        assert.strictEqual(findings(REFUSED['a box on hover'], area.path).length, 1);
    }
});

test('the finding names the line of the hover', () => {
    assert.strictEqual(findings('fn draw() {\n    div()\n        .hover(|style| style)\n}')[0].line, 5);
});

test('an edit that leaves a hand hover in the file is denied', () => {
    const existing = source(REFUSED['a box on hover']);
    const count = after => newViolations(WINDOW, existing, after, root()).filter(v => v.rule === 'hover').length;
    assert.strictEqual(designViolations(WINDOW, existing, root()).filter(v => v.rule === 'hover').length, 1);
    assert.strictEqual(count(`${existing}fn other() {}\n`), 1);
    assert.strictEqual(count(source(FINE['the kit press'])), 0);
});
