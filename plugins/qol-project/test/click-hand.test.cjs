'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { UNLIT, clickLiftViolations } = require('../bin/click-lift.cjs');
const { SELECTS, clickHandViolations } = require('../bin/click-hand.cjs');
const { designViolations, newViolations } = require('../bin/qol-design-guard.cjs');

const WINDOW = 'plugins/fixture/src/ui/view.rs';
const OWNER = 'libs/gpui/src/kit.rs';
const PARTS = 'plugins/fixture/src/ui/parts.rs';
const CLICK = '.on_click(cx.listener(|view, _, _, cx| view.open(cx)))';

function workspace(files = {}, owner = true) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'click-hand-'));
    const all = owner ? { [OWNER]: 'pub struct Kit;\n', ...files } : files;
    for (const [relative, text] of Object.entries(all)) {
        fs.mkdirSync(path.join(root, path.dirname(relative)), { recursive: true });
        fs.writeFileSync(path.join(root, relative), text);
    }
    return root;
}

function source(body) {
    return `use gpui::*;\nuse qol_gpui::kit;\n${body}\n`;
}

function findings(body, relative = WINDOW, root = workspace()) {
    return clickHandViolations(relative, source(body), root);
}

const ARROW = {
    'a bare element': `fn draw() { div().id("a")${CLICK} }`,
    'a lit element': `fn draw() { kit.lit(div(), lift).id("a")${CLICK} }`,
    'a row that is only picked': `fn draw() { kit.highlight_pick(div().id("a")${CLICK}, selected) }`,
    'a disabled part': `fn draw() { kit.unpressable(div()).id("a")${CLICK} }`,
    'a hand lift': `fn draw() { div().id("a").hover(|style| style.bg(lift))${CLICK} }`,
    'a row the pointer selects': `fn draw() { div().id("a").on_mouse_move(cx.listener(move |view, _, _, cx| view.select(index, cx)))${CLICK} }`,
    'a bound element': `fn draw() { let row = div().id("a"); row${CLICK} }`,
    'a wrapped element': `fn draw() { let row = div().id("a"); kit.lit(row, lift)${CLICK} }`,
    'a click added in when': `fn draw() { kit.lit(div().id("a"), lift).when(ready, |row| row${CLICK}) }`,
    'a helper that only lights': `fn row(kit: Kit) -> Div { kit.lit(div(), lift) }\nfn draw() { row(kit).id("a")${CLICK} }`,
    'a pressable child among others': `fn draw() { div().id("a").child(kit.pressable(div())).child(label)${CLICK} }`,
    'a remark that names it': `fn draw() { div().id("a") /* kit.pressable(row) */${CLICK} }`,
};

const HAND = {
    'pressable around it': `fn draw() { kit.pressable(div()).id("a")${CLICK} }`,
    'pointable around it': `fn draw() { kit.pointable(div(), lift).id("a")${CLICK} }`,
    'pressable over the click': `fn draw() { kit.pressable(div().id("a")${CLICK}) }`,
    'pressable in map': `fn draw() { div().id("a").map(|row| kit.pressable(row))${CLICK} }`,
    'a highlighted row': `fn draw() { kit.highlight(div().id("a"), selected)${CLICK} }`,
    'a kit button': `fn draw() { kit.button_ghost("a", label)${CLICK} }`,
    'a bound element pressed before': `fn draw() { let row = kit.pressable(div()).id("a"); row${CLICK} }`,
    'a pressed element lit later': `fn draw() { let row = kit.pressable(div()).id("a"); kit.lit(row, lift)${CLICK} }`,
    'a helper that presses': `fn row(kit: Kit) -> Div { kit.pressable(div()) }\nfn draw() { row(kit).id("a")${CLICK} }`,
    'one part that fills it': `fn draw() { div().id("a").child(kit.pointable(div(), lift))${CLICK} }`,
    'a click that only stops': 'fn draw() { div().id("a").on_click(|_, _, cx| cx.stop_propagation()) }',
    'a text field': `fn draw() { div().id("a").cursor_text()${CLICK} }`,
    'a drag that shows another shape': 'fn draw() { div().id("a").cursor(CursorStyle::OpenHand) }',
    'a part from another file': `fn draw() { SettingsRow::setting(kit)${CLICK} }`,
    'test code': `#[cfg(test)]\nmod tests { fn draw() { div().id("a").cursor_pointer()${CLICK} } }`,
};

const BY_HAND = {
    'cursor_pointer': 'fn draw() { kit.pressable(div()).cursor_pointer() }',
    'spaces and lines in the call': 'fn draw() { kit.pressable(div())\n    . cursor_pointer () }',
    'the shape by name': 'fn draw() { kit.pressable(div()).cursor(CursorStyle::PointingHand) }',
    'the shape by its full path': 'fn draw() { kit.pressable(div()).cursor(gpui::CursorStyle::PointingHand) }',
    'the shape from an import': 'use gpui::CursorStyle::PointingHand;',
    'a shape held in a constant': 'const SHAPE: CursorStyle = CursorStyle::PointingHand;',
};

test('an element that acts on one click and keeps the arrow is refused', () => {
    for (const [name, body] of Object.entries(ARROW)) {
        const found = findings(body);
        assert.strictEqual(found.length, 1, name);
        assert.strictEqual(found[0].rule, 'click-hand', name);
        assert.match(found[0].what, /keeps the arrow/, name);
        assert.match(found[0].use, /kit\.pressable/, name);
    }
});

test('an element that shows the hand passes', () => {
    for (const [name, body] of Object.entries(HAND)) assert.deepStrictEqual(findings(body), [], name);
});

test('the hand set outside the kit is refused, also where nothing takes a click', () => {
    for (const [name, body] of Object.entries(BY_HAND)) {
        const found = findings(body);
        assert.strictEqual(found.length, 1, name);
        assert.match(found[0].what, /by hand/, name);
    }
});

test('a listed element that one click only selects keeps the arrow, each in its own file', () => {
    for (const area of SELECTS) {
        assert.ok(area.why.length > 0);
        const arrow = `fn draw() { kit.highlight_pick(div().id(("${area.id}", row))${CLICK}, selected) }`;
        const hand = `fn draw() { kit.highlight(div().id(("${area.id}", row))${CLICK}, selected) }`;
        assert.deepStrictEqual(findings(arrow, area.path), [], area.id);
        assert.strictEqual(findings(arrow).length, 1, area.id);
        assert.match(findings(hand, area.path)[0].what, /only selects/, area.id);
        assert.deepStrictEqual(findings(hand), [], area.id);
    }
});

test('an empty area where a click dismisses keeps the arrow', () => {
    for (const area of UNLIT) {
        const body = `fn draw() { div().id("${area.id}")${CLICK} }`;
        assert.deepStrictEqual(findings(body, area.path), [], area.id);
        assert.strictEqual(findings(body).length, 1, area.id);
    }
});

test('a row that is only picked still lights up', () => {
    for (const name of ['a lit element', 'a row that is only picked', 'a click added in when', 'a helper that only lights']) {
        assert.deepStrictEqual(clickLiftViolations(WINDOW, source(ARROW[name]), workspace()), [], name);
    }
});

test('the owner is left alone and the rule rests in a repo without it', () => {
    const body = BY_HAND.cursor_pointer;
    assert.deepStrictEqual(findings(body, OWNER), []);
    assert.deepStrictEqual(findings(body, WINDOW, workspace({}, false)), []);
    assert.strictEqual(designViolations(WINDOW, source(body), workspace()).filter(v => v.rule === 'click-hand').length, 1);
});

test('an edit that leaves an arrow on a button in the file is denied', () => {
    const root = workspace();
    const existing = source(ARROW['a lit element']);
    const count = after => newViolations(WINDOW, existing, after, root).filter(v => v.rule === 'click-hand').length;
    assert.strictEqual(count(`${existing}fn other() {}\n`), 1);
    assert.strictEqual(count(source(HAND['pressable around it'])), 0);
});
