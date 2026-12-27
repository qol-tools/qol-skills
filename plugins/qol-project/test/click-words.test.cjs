'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { clickWordsViolations } = require('../bin/click-words.cjs');
const { clickLiftViolations } = require('../bin/click-lift.cjs');
const { clickHandViolations } = require('../bin/click-hand.cjs');
const { designViolations, newViolations } = require('../bin/qol-design-guard.cjs');

const WINDOW = 'plugins/fixture/src/ui/view.rs';
const OWNER = 'libs/gpui/src/kit.rs';
const CLICK = '.on_click(cx.listener(|view, _, _, cx| view.open(cx)))';

function workspace(owner = true) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'click-words-'));
    if (owner) {
        fs.mkdirSync(path.join(root, path.dirname(OWNER)), { recursive: true });
        fs.writeFileSync(path.join(root, OWNER), 'pub struct Kit;\n');
    }
    return root;
}

const source = body => `use gpui::*;\nuse qol_gpui::kit;\n${body}\n`;
const findings = (body, relative = WINDOW, root = workspace()) => clickWordsViolations(relative, source(body), root);

const BOXED_WORDS = {
    'words with a lift': `fn draw() { kit.pointable(div().id("a"), lift).child("Clear all")${CLICK} }`,
    'words with room round them': `fn draw() { kit.pointable(div(), lift).h_full().px(px(SPACE_CELL)).text_color(soft).child(label)${CLICK} }`,
    'words that only select': `fn draw() { kit.lit(div().id("a"), lift).child(label)${CLICK} }`,
    'a layer laid over words': `fn draw() { kit.pointable(div().id("a").absolute().top_0().bottom_0().left(px(-SPACE_STACK)).rounded(px(RADIUS_TIGHT)), lift)${CLICK} }`,
    'a helper without a box': `fn line() -> Div { div().h(px(LINE)).px(px(SPACE_INSET)).flex() }\nfn draw() { kit.pointable(line(), lift).child(label)${CLICK} }`,
    'a box only on a child': `fn draw() { kit.pointable(div().id("a").child(div().bg(fill)), lift)${CLICK} }`,
    'the call on several lines': `fn draw() { qol_gpui::kit::kit()\n    .pointable(\n        div().id("a"),\n        lift,\n    )\n    .child(label)${CLICK} }`,
};

const FINE = {
    'words that light': `fn draw() { kit.word_press(div().id("a")).child(kit.lit_words(soft, ink, |ink| word(ink)))${CLICK} }`,
    'a box with a fill': `fn draw() { kit.pointable(div().bg(fill), lift).child(label)${CLICK} }`,
    'a box with a line': `fn draw() { kit.pointable(div(), lift).border(px(LINE)).child(label)${CLICK} }`,
    'a row across the list': `fn draw() { kit.pointable(div().w_full(), lift).child(label)${CLICK} }`,
    'an icon button with a size': `fn draw() { kit.pointable(div().size(px(HEIGHT_INLINE)), lift).child(mark)${CLICK} }`,
    'a helper with a box': `fn well() -> Div { div().h(px(LINE)).bg(fill) }\nfn draw() { kit.pointable(well(), lift).child(label)${CLICK} }`,
    'a chip of the kit': `fn draw() { kit.pointable(kit.chip(chip, ground), lift)${CLICK} }`,
    'an element handed over': `fn draw() { kit.pointable(row, lift)${CLICK} }`,
    'a remark that names it': 'fn draw() { /* kit.pointable(div(), lift) */ div() }',
    'test code': '#[cfg(test)]\nmod tests { fn draw() { kit.pointable(div(), lift) } }',
};

test('a box behind bare words is refused', () => {
    for (const [name, body] of Object.entries(BOXED_WORDS)) {
        const found = findings(body);
        assert.strictEqual(found.length, 1, name);
        assert.strictEqual(found[0].rule, 'click-words', name);
        assert.match(found[0].use, /kit\.word_press/, name);
    }
});

test('lit words and lifted boxes pass', () => {
    for (const [name, body] of Object.entries(FINE)) assert.deepStrictEqual(findings(body), [], name);
});

test('words that take a click must be drawn lit', () => {
    const found = findings(`fn draw() { kit.word_press(div().id("a")).child(label)${CLICK} }`);
    assert.strictEqual(found.length, 1);
    assert.match(found[0].use, /kit\.lit_words/);
});

test('lit words answer the lift and the hand rule', () => {
    const body = source(FINE['words that light']);
    assert.deepStrictEqual(clickLiftViolations(WINDOW, body, workspace()), []);
    assert.deepStrictEqual(clickHandViolations(WINDOW, body, workspace()), []);
});

test('the finding names the line of the lift', () => {
    assert.strictEqual(findings('fn draw() {\n    kit\n        .pointable(div(), lift)\n}')[0].line, 5);
});

test('the owner is left alone and the rule rests in a repo without it', () => {
    const body = BOXED_WORDS['words with a lift'];
    assert.deepStrictEqual(findings(body, OWNER), []);
    assert.deepStrictEqual(findings(body, WINDOW, workspace(false)), []);
    assert.strictEqual(designViolations(WINDOW, source(body), workspace()).filter(v => v.rule === 'click-words').length, 1);
});

test('an edit that leaves a boxed word in the file is denied', () => {
    const root = workspace();
    const existing = source(BOXED_WORDS['words with a lift']);
    const count = after => newViolations(WINDOW, existing, after, root).filter(v => v.rule === 'click-words').length;
    assert.strictEqual(count(`${existing}fn other() {}\n`), 1);
    assert.strictEqual(count(source(FINE['words that light'])), 0);
});
