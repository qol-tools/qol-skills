'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { hintWordViolations, readWords } = require('../bin/hint-word.cjs');
const { designViolations, newViolations } = require('../bin/qol-design-guard.cjs');

const WINDOW = 'plugins/fixture/src/ui/view.rs';
const OWNER = 'libs/gpui/src/word.rs';
const LIST = `pub struct Word(&'static str);
impl Word {
    pub const BACK: Self = Self("back");
    pub const CLOSE: Self = Self("close");
    pub const CANCEL: Self = Self("cancel");
    pub const OPEN: Self = Self("open");
    pub const PICK_UP: Self = Self("pick up");
}
`;
const WORDS = new Map([['back', 'BACK'], ['close', 'CLOSE'], ['cancel', 'CANCEL'], ['open', 'OPEN'], ['pick up', 'PICK_UP']]);

function workspace(list) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hint-word-'));
    if (list) {
        fs.mkdirSync(path.join(root, path.dirname(OWNER)), { recursive: true });
        fs.writeFileSync(path.join(root, OWNER), list);
    }
    return root;
}

function findings(body, relative = WINDOW) {
    return hintWordViolations(relative, `use qol_gpui::{Key, Word};\n${body}\n`, WORDS);
}

const TYPED = [
    'fn draw() { kit.hint(Key::ENTER, "open"); }',
    'fn draw() { kit.hint(Key::ENTER, "launch it"); }',
    'fn draw() { kit\n    .hint(\n        Key::ENTER,\n        "open",\n    ); }',
    'fn draw() { kit.hint(key, "open"); }',
    'fn draw() { kit.hint_keys(&[Key::LEFT, Key::RIGHT], "step"); }',
    'fn draw() { kit.hint_button("id", key, "open", |_, _, _| {}); }',
    'fn draw() { SettingsHint::new(Key::ENTER, "open"); }',
    'fn draw() { SettingsHint::new(FILTER_KEY, "filter"); }',
    'fn draw() { SettingsHint::new(Key::ENTER, format!("open in {app}")); }',
    'fn draw() { SettingsHint::new(Key::ENTER, "open".to_string()); }',
    'fn draw() { SettingsHint::new(Key::ENTER, if add { "add" } else { "open" }); }',
    'fn draw() { SettingsHint::new(Key::ENTER, match add { true => "add", false => "open" }); }',
    'fn draw() { SettingsHint::new(Key::ENTER, HintLabel::from_plugin("open")); }',
    'fn draw() { HintLabel::from_plugin("open"); }',
    'fn draw() { HintDescriptor::new(Key::ENTER, "open", 2); }',
    'fn draw() { HintDescriptor::pinned(key, "open"); }',
    'const ROW: Binding = Binding { keys: &["enter"], hint: Some(Hint::new("open", 1)) };',
    'fn draw() { let hints = [(Key::ENTER, "open", Command::Open)]; }',
    'fn draw() { hints.push((qol_gpui::Key::letter(\'q\'), "quit app", Command::Quit)); }',
    'fn draw() { row(Key::TAB.shift(), "open"); }',
    'fn draw() { SettingsAnswer::new(action, label, detail, "discard"); }',
    'fn draw() { settings_action_word(("row", index), "open", busy, row, kit); }',
];

const LEAVING = [
    ['a typed word', 'fn draw() { kit.hint(Key::ESC, "quit"); }'],
    ['a typed word the list holds', 'fn draw() { kit.hint(Key::ESC, "back"); }'],
    ['another word of the list', 'fn draw() { kit.hint(Key::ESC, Word::OPEN); }'],
    ['one wrong branch', 'fn draw() { kit.hint(Key::ESC, if up { Word::BACK } else { Word::OPEN }); }'],
    ['a word from a variable', 'fn draw() { SettingsHint::new(Key::ESC, escape); }'],
    ['a word the plugin declares', 'fn draw() { SettingsHint::new(Key::ESC, HintLabel::from_plugin(&leave)); }'],
    ['a key among several', 'fn draw() { kit.hint_keys(&[Key::ESC], Word::OPEN); }'],
    ['a tuple', 'fn draw() { let hints = [(Key::ESC, Word::OPEN, Command::Quit)]; }'],
    ['a key table', 'const ROW: Binding = Binding { keys: &["escape"], hint: Some(Hint::pinned(Word::OPEN)) };'],
];

const SHARED = [
    'fn draw() { kit.hint(Key::ENTER, Word::OPEN); }',
    'fn draw() { kit.hint(Key::ENTER, Word::OPEN.within(&app)); }',
    'fn draw() { kit.hint(Key::ENTER, Word::OPEN.with("Homebrew")); }',
    'fn draw() { kit.hint(Key::ESC, Word::BACK); }',
    'fn draw() { kit.hint(Key::ESC, if up { Word::BACK } else { Word::CLOSE }); }',
    'fn draw() { kit.hint(Key::ESC, match step { Step::Up => Word::BACK, _ => qol_gpui::Word::CANCEL }); }',
    'fn draw() { HintLabel::from_plugin(&action.label); }',
    'fn draw() { SettingsHint::busy("saving"); }',
    'const ROW: Binding = Binding { id: "leave", keys: &["escape"], hint: Some(Hint::pinned(Word::CANCEL)) };',
    'const ROW: Binding = Binding { id: "copy", keys: &["ctrl+c"], hint: Some(Hint::new(Word::OPEN, 1)) };',
    'fn draw() { kit.keycap_inked(Key::ESC, key_ink); }',
    'fn draw() { kit.hint_button("id", Key::ENTER, Word::OPEN, |_, _, _| {}); }',
    'fn draw() { settings_action_word(("row", index), verb, busy, row, kit); }',
    'fn draw() { log::info!("open"); div().child("open"); }',
    'const NOTE: &str = "kit.hint(Key::ENTER, \\"open\\")";',
    '#[cfg(test)]\nmod tests { fn draw() { kit.hint(Key::ENTER, "open"); } }',
];

test('a hint word typed by hand is refused in every spelling', () => {
    for (const source of TYPED) {
        const found = findings(source);
        assert.ok(found.length > 0, source);
        assert.ok(found.every(f => f.rule === 'hint-word' && f.line >= 2 && f.what.includes('by hand')), source);
    }
});

test('a word the list holds is named in the message, any other sends to the list', () => {
    assert.strictEqual(findings('fn draw() { kit.hint(key, "Pick up"); }')[0].use, 'Word::PICK_UP');
    assert.match(findings('fn draw() { kit.hint(key, "lift"); }')[0].use, /libs\/gpui\/src\/word\.rs/);
});

test('escape says back, close or cancel and nothing else', () => {
    for (const [name, source] of LEAVING) {
        const found = findings(source);
        assert.strictEqual(found.length, 1, name);
        assert.match(found[0].use, /Word::BACK.*Word::CLOSE.*Word::CANCEL/, name);
    }
});

test('a shared word, a plugin\'s own text, busy text and test code pass', () => {
    for (const source of SHARED) assert.deepStrictEqual(findings(source), [], source);
});

test('the list itself and code that draws no window are left alone', () => {
    assert.deepStrictEqual(hintWordViolations(OWNER, LIST, WORDS), []);
    assert.deepStrictEqual(hintWordViolations('tools/cli/src/draw.rs', 'fn draw() { legend.hint(key, "save"); }\n', WORDS), []);
});

test('the rule reads the list from the repo and rests where there is none', () => {
    const typed = 'use gpui::*;\nfn draw() { kit.hint(Key::ENTER, "open"); }\n';
    const words = root => designViolations(WINDOW, typed, root).filter(v => v.rule === 'hint-word');
    assert.deepStrictEqual(readWords(workspace(LIST)), WORDS);
    assert.strictEqual(words(workspace(LIST)).length, 1);
    assert.deepStrictEqual(words(workspace(null)), []);
});

test('an edit that leaves a typed hint word in the file is denied', () => {
    const root = workspace(LIST);
    const existing = 'use gpui::*;\nfn draw() { kit.hint(Key::ENTER, "open"); }\n';
    const count = after => newViolations(WINDOW, existing, after, root).filter(v => v.rule === 'hint-word').length;
    assert.strictEqual(count(`${existing}fn other() {}\n`), 1);
    assert.strictEqual(count(existing.replace('"open"', 'Word::OPEN')), 0);
});

test('a page that opens rows through the shared word still has to show the open part', () => {
    const page = 'apps/tray/src/settings_surface/platform/native_tools/peers/view.rs';
    const rule = body => designViolations(page, `use gpui::*;\n${body}\n`, workspace(LIST)).filter(v => v.rule === 'opening').length;
    const row = 'fn row() { SettingsRow::setting(id)';
    assert.strictEqual(rule(`${row}; hint(Key::ENTER, Word::OPEN); }`), 1);
    assert.strictEqual(rule(`${row}.opens(true); hint(Key::ENTER, Word::OPEN); }`), 0);
    assert.strictEqual(rule(`${row}; hint(Key::ENTER, Word::OPEN_GITHUB); }`), 0);
});
