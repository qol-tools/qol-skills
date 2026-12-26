'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { liveHintViolations } = require('../bin/live-hint.cjs');
const { designViolations, newViolations } = require('../bin/qol-design-guard.cjs');

const WINDOW = 'plugins/fixture/src/ui/view.rs';
const KEYS = 'plugins/fixture/src/ui/keys.rs';
const DRAWER = 'libs/gpui/src/keymap/legend.rs';

function workspace(files = {}, drawer = true) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-hint-'));
    const all = drawer ? { [DRAWER]: 'pub struct Hint;\n', ...files } : files;
    for (const [relative, text] of Object.entries(all)) {
        fs.mkdirSync(path.join(root, path.dirname(relative)), { recursive: true });
        fs.writeFileSync(path.join(root, relative), text);
    }
    return root;
}

function findings(body, relative = WINDOW, root = workspace()) {
    return liveHintViolations(relative, `use qol_gpui::{Key, Word};\n${body}\n`, root);
}

function table(rows) {
    return `use qol_gpui::keymap::{Binding, Hint};
pub(super) const KEYS: &[Binding<Command, Moment>] = &[
${rows.map(row => `    Binding { id: "row", ${row}, when: |_| true },`).join('\n')}
];
`;
}

const REMOVE = 'action: Some(Command::Remove), keys: &["Delete"], shown: None, hint: Some(Hint::new(Word::REMOVE, 1))';
const ASKS = 'fn on_key(&mut self, event: &KeyDownEvent) { if let Some(command) = self.keys.action(&event.keystroke, &self.moment()) { self.run(command); } }\n';
const RUNS = 'fn run(&mut self, command: Command) { match command { Command::Remove => self.remove() } }\n';

function tableFindings(rows, view) {
    const root = workspace({ [WINDOW]: `use qol_gpui::kit;\n${view}` });
    return liveHintViolations(KEYS, table(rows), root);
}

const BY_HAND = [
    'fn draw() { kit.hint(Key::ENTER, Word::OPEN); }',
    'fn draw() { kit\n    .hint(\n        Key::ENTER,\n        Word::OPEN,\n    ); }',
    'fn draw() { qol_gpui::kit::kit().hint(key, label); }',
    'fn draw() { kit.hint_keys(&[Key::LEFT, Key::RIGHT], Word::MOVE); }',
    'fn draw() { kit.hint_button("id", key, Word::OPEN, |_, _, _| {}); }',
    'fn draw() { kit.hint_labelled(key, label); }',
    'fn draw() { SettingsHint::new(Key::ENTER, Word::OPEN); }',
    'fn draw() { components::SettingsHint :: new(Key::ENTER, Word::OPEN); }',
    'fn draw() { hints.push(HintDescriptor::new(Key::ENTER, Word::OPEN, 2)); }',
    'fn draw() { HintDescriptor::pinned(Key::ESC, Word::BACK); }',
    'fn draw() { keys.into_iter().map(HintDescriptor::pinned); }',
    'fn draw() { SettingsHint { key: Some(Key::ENTER), label, tone, busy: false }; }',
    'fn draw() { HintDescriptor { key, label, priority: 1, pinned: false }; }',
    'fn draw() { let hints = [(Key::ENTER, Word::OPEN, Command::Open)]; }',
    'fn draw() { hints.push((qol_gpui::Key::letter(\'q\'), Word::QUIT_APP.into(), Command::Quit)); }',
    'fn draw() { row(REMOVE_KEY, Word::REMOVE); }',
    'fn draw() { row(Key::TAB.shift(), HintLabel::from_plugin(&label)); }',
];

const SHARED = [
    'fn draw() { self.keys.legend_bar(&self.moment(), width); }',
    'fn draw() { self.keys.settings_hints(&self.moment()); }',
    'fn draw() { SettingsHint::busy("saving"); CustomHints::busy("saving"); }',
    'fn draw() { kit.hint_bar(); question.hints(); }',
    'fn draw() { kit.keycap_inked(Key::ESC, ink); kit.chip(Chip::Key(REMOVE_KEY), ground); }',
    'fn draw() { SettingsAnswer::new(action, label, detail, Word::DISCARD); }',
    'fn draw(hint: SettingsHint) -> HintDescriptor { hint.label }',
    'const NOTE: &str = "kit.hint(Key::ENTER, Word::OPEN)";',
    '#[cfg(test)]\nmod tests { fn draw() { SettingsHint::new(Key::ENTER, Word::OPEN); } }',
];

test('a hint built by hand is refused in every spelling', () => {
    for (const source of BY_HAND) {
        const found = findings(source);
        assert.ok(found.length > 0, source);
        assert.ok(found.every(f => f.rule === 'live-hint' && f.line >= 2 && f.what.includes('by hand')), source);
        assert.match(found[0].use, /key table/, source);
    }
});

test('a legend, a busy note, a bare key cap and test code pass', () => {
    for (const source of SHARED) assert.deepStrictEqual(findings(source), [], source);
});

test('a table whose rows run the keys passes', () => {
    const free = [
        'action: None, keys: &[], shown: Some(Key::TYPE), hint: Some(Hint::new(Word::FILTER, 1))',
        'action: None, keys: &[], shown: Some(Key::WHEEL), hint: Some(Hint::new(Word::ZOOM, 1))',
        'action: Some(Command::Hidden), keys: &["Up"], shown: None, hint: None',
    ];
    assert.deepStrictEqual(tableFindings([REMOVE, ...free], ASKS + RUNS), []);
});

test('a table no key press asks is refused once', () => {
    const found = tableFindings([REMOVE, REMOVE], RUNS);
    assert.strictEqual(found.length, 1);
    assert.match(found[0].what, /no key press asks/);
    assert.match(found[0].use, /\.action\(&event\.keystroke/);
    assert.strictEqual(tableFindings([REMOVE], `#[cfg(test)]\nmod tests { ${ASKS} }\n${RUNS}`).length, 1);
});

test('a hint on a row without a command is refused', () => {
    const rows = [
        'action: None, keys: &["Delete"], shown: None, hint: Some(Hint::new(Word::REMOVE, 1))',
        'action: None, keys: &[], shown: Some(Key::ENTER.shift()), hint: Some(Hint::new(Word::NEW_LINE, 1))',
    ];
    for (const row of rows) {
        const found = tableFindings([row], ASKS + RUNS);
        assert.strictEqual(found.length, 1, row);
        assert.match(found[0].what, /runs nothing/, row);
    }
});

test('a hint whose command nobody runs, or whose arm is empty, is refused', () => {
    const enabled = 'impl qol_gpui::keymap::Command<Moment> for Command { fn enabled(self, now: &Moment) -> bool { match self { Command::Remove => now.removable } } }\n';
    const missing = tableFindings([REMOVE], ASKS + enabled);
    assert.strictEqual(missing.length, 1);
    assert.match(missing[0].what, /no key handler runs/);
    for (const arm of ['{}', '()', 'return', '{ return; }', '{\n        }']) {
        const found = tableFindings([REMOVE], `${ASKS}fn run() { match command { Command::Remove => ${arm}, } }\n`);
        assert.strictEqual(found.length, 1, arm);
        assert.match(found[0].what, /arm does nothing/, arm);
    }
});

test('an arm may sit inside Some, among others, behind a guard or beside an empty one', () => {
    const arms = [
        'fn run() { match command { Some(Command::Remove) => self.remove(), None => {} } }\n',
        'fn run() { match command { Command::Other | Command::Remove => self.remove(), } }\n',
        'fn run() { match command { Command::Remove | Command::Other => self.remove(), } }\n',
        'fn run() { match command { Command::Remove if self.count >= 1 => self.remove(), } }\n',
        'fn run() { match command { Command::Remove => {} } }\nfn typed() { match command { Some(Command::Remove) => self.remove(), } }\n',
    ];
    for (const arm of arms) assert.deepStrictEqual(tableFindings([REMOVE], ASKS + arm), [], arm);
});

test('a table in a keys folder is answered by the window above it', () => {
    const keys = 'plugins/fixture/src/ui/editor/keys/mod.rs';
    const root = workspace({ 'plugins/fixture/src/ui/editor/mod.rs': `use qol_gpui::kit;\n${ASKS}${RUNS}` });
    assert.deepStrictEqual(liveHintViolations(keys, table([REMOVE]), root), []);
});

test('a file beside the window that cannot be read stops no finding', () => {
    const root = workspace({ 'plugins/fixture/src/ui/other.rs/kept.txt': '' });
    fs.symlinkSync(path.join(root, 'gone.rs'), path.join(root, 'plugins/fixture/src/ui/linked.rs'));
    assert.match(liveHintViolations(KEYS, table([REMOVE]), root)[0].what, /no key press asks/);
});

test('the owners draw hints and code that draws no window is left alone', () => {
    const body = 'fn draw() { HintDescriptor::new(key, label, 1); }';
    assert.deepStrictEqual(findings(body, DRAWER), []);
    assert.deepStrictEqual(liveHintViolations('tools/cli/src/draw.rs', 'fn draw() { legend.hint(key, word); }\n', workspace()), []);
    assert.strictEqual(findings(body, 'libs/gpui/src/settings_panel/view/mod.rs').length, 1);
});

test('the rule rests in a repo without the shared legend', () => {
    const source = `use gpui::*;\n${BY_HAND[0]}\n`;
    const count = root => designViolations(WINDOW, source, root).filter(v => v.rule === 'live-hint').length;
    assert.strictEqual(count(workspace()), 1);
    assert.strictEqual(count(workspace({}, false)), 0);
});

test('an edit that leaves a hand-built hint in the file is denied', () => {
    const root = workspace();
    const existing = `use gpui::*;\n${BY_HAND[0]}\n`;
    const count = after => newViolations(WINDOW, existing, after, root).filter(v => v.rule === 'live-hint').length;
    assert.strictEqual(count(`${existing}fn other() {}\n`), 1);
    assert.strictEqual(count('use gpui::*;\nfn draw() { self.keys.legend_bar(&now, width); }\n'), 0);
});
