'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { UNLIT, clickLiftViolations } = require('../bin/click-lift.cjs');
const { designViolations, newViolations } = require('../bin/qol-design-guard.cjs');

const WINDOW = 'plugins/fixture/src/ui/view.rs';
const OWNER = 'libs/gpui/src/kit.rs';
const PARTS = 'plugins/fixture/src/ui/parts.rs';
const CLICK = '.on_click(cx.listener(|view, _, _, cx| view.open(cx)))';

function workspace(files = {}, owner = true) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'click-lift-'));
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
    return clickLiftViolations(relative, source(body), root);
}

const DARK = {
    'a bare element': `fn draw() { div().id("a")${CLICK} }`,
    'a pointer shape alone': `fn draw() { div().id("a").cursor_pointer()${CLICK} }`,
    'spaces and lines in the call': 'fn draw() { div().id("a")\n    . on_click (|_, _, _| {}) }',
    'a lit child among others': `fn draw() { div().id("a").child(kit.pointable(div(), lift)).child(label)${CLICK} }`,
    'a bound element': `fn draw() { let row = div().id("a"); row${CLICK} }`,
    'a click added in when': `fn draw() { div().id("a").when(ready, |row| row${CLICK}) }`,
    'a click added in when_some': `fn draw() { div().id("a").when_some(open, |row, open| row.on_click(open)) }`,
    'a click added in map': `fn draw() { div().id("a").map(|row| row${CLICK}) }`,
    'a helper that does not light': `fn row() -> Div { div().px(px(SPACE_CELL)) }\nfn draw() { row().id("a")${CLICK} }`,
    'a listener that names pointable': 'fn draw() { div().id("a").on_click(|_, _, _| pointable(1)) }',
    'a remark that names it': `fn draw() { div().id("a") /* kit.pointable(row, lift) */${CLICK} }`,
    'a string that names it': `fn draw() { div().id("pointable(")${CLICK} }`,
    'another element that lights': `fn draw() { let other = kit.pointable(div(), lift); let row = div().id("a"); row${CLICK} }`,
    'one of two parts that lights': `fn draw() { let part = match kind { A => { let part = kit.pointable(div(), lift); part } B => { let part = div(); part } }; div().id("a").child(part)${CLICK} }`,
};

DARK['a wrapper named like the lit part inside it'] = `fn draw() { let card = match kind { A => { let card = kit.pointable(div(), lift); card } B => { let card = div(); card } }; let card = div().id("a")${CLICK}.child(card); card }`;

const LIT = {
    'pointable around it': `fn draw() { kit.pointable(div(), rgb(ground.lift)).id("a")${CLICK} }`,
    'pointable over the click': `fn draw() { kit.pointable(div().id("a")${CLICK}, rgb(ground.lift)) }`,
    'pointable in map': `fn draw() { div().id("a").map(|row| kit.pointable(row, lift))${CLICK} }`,
    'pointable on several lines': `fn draw() { qol_gpui::kit::kit()\n    .pointable(\n        div(),\n        lift,\n    )\n    .id("a")${CLICK} }`,
    'a highlighted row': `fn draw() { kit.highlight(div().id("a"), selected)${CLICK} }`,
    'a kit button': `fn draw() { kit.button_ghost("a", label)${CLICK} }`,
    'a bound element lit before': `fn draw() { let row = kit.pointable(div(), lift).id("a"); row${CLICK} }`,
    'a bound element lit after': `fn draw() { let row = div().id("a")${CLICK}; kit.pointable(row, lift) }`,
    'a click added in when': `fn draw() { kit.pointable(div().id("a"), lift).when(ready, |row| row${CLICK}) }`,
    'a helper that lights': `fn row(kit: Kit) -> Div { kit.pointable(div(), lift) }\nfn draw() { row(kit).id("a")${CLICK} }`,
    'a helper that calls one': `fn inner(kit: Kit) -> Div { kit.pointable(div(), lift) }\nfn row(kit: Kit) -> Div { inner(kit).px(px(SPACE_CELL)) }\nfn draw() { row(kit).id("a")${CLICK} }`,
    'one part that fills it': `fn draw() { div().id("a").child(kit.pointable(div(), lift))${CLICK} }`,
    'a layer over the whole': `fn draw() { div().id("a").child(label).child(kit.pointable(div().absolute().inset_0(), lift))${CLICK} }`,
    'a click that only stops': 'fn draw() { div().id("a").on_click(|_, _, cx| cx.stop_propagation()) }',
    'a row the pointer selects': `fn draw() { div().id("a").on_mouse_move(cx.listener(move |view, _, _, cx| view.select(index, cx)))${CLICK} }`,
    'a text field': `fn draw() { div().id("a").cursor_text()${CLICK} }`,
    'a part from another file': `fn draw() { SettingsRow::setting(kit)${CLICK} }`,
    'test code': `#[cfg(test)]\nmod tests { fn draw() { div().id("a")${CLICK} } }`,
};

test('an element that takes a click and stays dark is refused', () => {
    for (const [name, body] of Object.entries(DARK)) {
        const found = findings(body);
        assert.strictEqual(found.length, 1, name);
        assert.strictEqual(found[0].rule, 'click-lift', name);
        assert.match(found[0].use, /kit\.pointable/, name);
    }
});

test('an element that lights up passes', () => {
    for (const [name, body] of Object.entries(LIT)) assert.deepStrictEqual(findings(body), [], name);
});

test('the finding names the line of the click', () => {
    assert.strictEqual(findings('fn draw() {\n    div()\n        .id("a")\n        .on_click(|_, _, _| {})\n}')[0].line, 6);
});

test('a helper in another file is followed by its module', () => {
    const body = `fn draw() { parts::row(kit).id("a")${CLICK} }`;
    const lights = workspace({ [PARTS]: source('pub fn row(kit: Kit) -> Div { kit.pointable(div(), lift) }') });
    const dark = workspace({
        [PARTS]: source('pub fn row(kit: Kit) -> Div { div() }'),
        'plugins/fixture/src/ui/other.rs': source('pub fn row(kit: Kit) -> Div { kit.pointable(div(), lift) }'),
    });
    assert.deepStrictEqual(findings(body, WINDOW, lights), []);
    assert.strictEqual(findings(body, WINDOW, dark).length, 1);
});

test('a part that fills the element counts by what its render draws', () => {
    const body = `fn draw() { div().id("a").child(Tile::new(kit))${CLICK} }`;
    const tile = drawn => workspace({ [PARTS]: source(`impl RenderOnce for Tile { fn render(self) -> impl IntoElement { ${drawn} } }`) });
    assert.deepStrictEqual(findings(body, WINDOW, tile('self.kit.pointable(div(), lift)')), []);
    assert.strictEqual(findings(body, WINDOW, tile('div()')).length, 1);
});

test('only the listed empty areas may stay dark, each in its own file', () => {
    for (const area of UNLIT) {
        assert.ok(area.why.length > 0);
        const body = `fn draw() { div().id("${area.id}").when(open, |room| room${CLICK}) }`;
        assert.deepStrictEqual(findings(body, area.path), [], area.id);
        assert.strictEqual(findings(body).length, 1, area.id);
    }
});

test('the owner is left alone and the rule rests in a repo without it', () => {
    const body = DARK['a bare element'];
    assert.deepStrictEqual(findings(body, OWNER), []);
    assert.deepStrictEqual(findings(body, WINDOW, workspace({}, false)), []);
    assert.strictEqual(designViolations(WINDOW, source(body), workspace()).filter(v => v.rule === 'click-lift').length, 1);
});

test('an edit that leaves a dark element in the file is denied', () => {
    const root = workspace();
    const existing = source(DARK['a bare element']);
    const count = after => newViolations(WINDOW, existing, after, root).filter(v => v.rule === 'click-lift').length;
    assert.strictEqual(count(`${existing}fn other() {}\n`), 1);
    assert.strictEqual(count(source(LIT['pointable around it'])), 0);
});
