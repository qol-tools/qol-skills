'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { tileLetterViolations } = require('../bin/tile-letters.cjs');
const { designViolations } = require('../bin/qol-design-guard.cjs');

const VIEW = 'libs/gpui/src/settings_panel/view/list_card.rs';
const TRAY = 'apps/tray/src/settings_surface/platform/native_tools/view.rs';
const PLUGIN = 'plugins/lights/src/daemon/mod.rs';
const OWNER = 'libs/gpui/src/settings_panel/components/tile.rs';

const DRAWN = {
    'letters made from names': [VIEW, 'fn art(names: &[&str]) { let found = crate::pictures::letters_for(&names); }\n'],
    'letters made through a method path': [TRAY, 'fn art() { qol_gpui::pictures::letters_for (&names); }\n'],
    'a typed spec': [TRAY, 'fn art() -> String { "letters:?".to_string() }\n'],
    'a formatted spec': [VIEW, 'fn art(short: &str) -> String { format!("letters:{short}") }\n'],
    'a raw spec': [VIEW, 'fn art() -> &\'static str { r"letters:AT" }\n'],
    'a plugin that answers with letters': [PLUGIN, 'fn option() -> Value { json!({ "picture": "letters:DL" }) }\n'],
    'a spec kept in a constant': [PLUGIN, 'const ART: &str = "letters:";\n'],
};

const FINE = {
    'the owner': [OWNER, 'fn art() -> String { let found = pictures::letters_for(&names); format!("letters:{found}") }\n'],
    'the drawing itself': ['libs/gpui/src/pictures/library.rs', 'fn letters_for(names: &[&str]) {} const A: &str = "letters:?";\n'],
    'a picture': [PLUGIN, 'fn option() -> Value { json!({ "picture": "light:auto" }) }\n'],
    'a word about letters': [VIEW, 'fn text() -> &\'static str { "only letters: a to z" }\n'],
    'the spec grammar': ['libs/config/src/contract/pictures.rs', 'const SAMPLE: &str = "letters:AT";\n'],
    'test code': [VIEW, '#[cfg(test)]\nmod tests { fn art() -> &\'static str { "letters:AT" } }\n'],
    'a test file': ['libs/gpui/tests/pictures.rs', 'const GOLDEN: &str = "letters:AT";\n'],
    'key remapping': ['plugins/keyremap/src/app.rs', 'const KEY: &str = "letters:A";\n'],
};

for (const [name, [relative, body]] of Object.entries(DRAWN)) {
    test('letters: ' + name, () => {
        const found = tileLetterViolations(relative, body);
        assert.strictEqual(found.length, 1, JSON.stringify(found));
        assert.strictEqual(found[0].rule, 'tile-letters');
    });
}

for (const [name, [relative, body]] of Object.entries(FINE)) {
    test('pictures: ' + name, () => {
        assert.deepStrictEqual(tileLetterViolations(relative, body), []);
    });
}

test('the design guard reports letters', () => {
    const [relative, body] = DRAWN['a typed spec'];
    assert.ok(designViolations(relative, body).some(found => found.rule === 'tile-letters'));
});
