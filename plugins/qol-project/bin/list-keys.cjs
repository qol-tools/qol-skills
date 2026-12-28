'use strict';

const serde = require('./rust-serde.cjs');
const { SHARED } = require('./click-walk.cjs');

const TREE_RULES = ['list-keys'];
const OWNER = 'libs/gpui/src/list_keys.rs';
const KEYMAP = 'libs/gpui/src/keymap/';
const BOUND = /^(?:Up|Down|PageUp|PageDown)$/;
const HEARD = /^(?:up|down|pageup|pagedown)$/;
const OWNED = 'bind list_keys::ALL (or list_keys::BESIDE_TEXT where Home and End move the cursor in a text) to one command, read it with ListStep::of(keystroke) and move with step.walk(rows, selected, page) or step.along(count, selected, page), which stop at both ends and jump a page';

const ELSEWHERE = {
    'libs/gpui/src/color_wheel.rs': 'the arrows move the colour point',
    'libs/gpui/src/source_grid/keys.rs': 'a grid of screens and windows',
    'libs/gpui/src/settings_panel/components/tile.rs': 'a grid of pictures',
    'libs/gpui/src/settings_panel/view/choose_card.rs': 'a grid of pictures',
    'libs/gpui/src/settings_panel/view/placement_card.rs': 'the arrows move the notification spot',
    'plugins/alt-tab/src/app/keys.rs': 'a grid of window cards',
    'plugins/shot/src/ui/editor/keys/mod.rs': 'a row of buttons',
    'plugins/shot/src/ui/editor/mod.rs': 'the lines of a text on the picture',
    'plugins/shot/src/ui/preview.rs': 'a row of buttons',
    'plugins/image-viewer/src/ui/keys.rs': 'the next and previous picture',
};
const ELSEWHERE_IDS = {
    'libs/gpui/src/settings_panel/view/entries_keys.rs': ['carry_up', 'carry_up_by_ctrl', 'carry_down'],
    'libs/gpui/src/settings_panel/view/display_keys.rs': ['nudge_up', 'nudge_down'],
    'libs/gpui/src/settings_panel/view/keys.rs': ['move_on_wheel'],
    'plugins/launcher/src/ui/keys.rs': ['scroll_down', 'scroll_up'],
    'plugins/cli-sessions/src/ui/keys.rs': ['unfold'],
};

function bindingOf(clean, index) {
    const ids = [...clean.slice(0, index).matchAll(/\bid\s*:\s*"([^"]*)"/g)];
    return ids.length ? ids[ids.length - 1][1] : null;
}

function guard(clean, string) {
    const after = clean.slice(string.end, string.end + 240);
    const match = after.match(/^\s*(?:\|\s*"[^"]*"\s*)*if\b([^=]*(?:==[^=]*)*?)=>/);
    return match ? match[1] : '';
}

function heard({ clean, skeleton }, string) {
    const after = clean.slice(string.end, string.end + 240);
    const before = skeleton.slice(Math.max(0, string.start - 40), string.start);
    if (/^\s*(?:\|\s*"[^"]*"\s*)*(?:=>|if\b)/.test(after)) return true;
    if (/[=!]=\s*&?\s*$/.test(before)) return true;
    if (/^\s*(?:\|\s*"[^"]*"\s*)*\)/.test(after) && /\bmatches!\s*\(/.test(clean.slice(Math.max(0, string.start - 120), string.start))) return true;
    return /[(|]\s*$/.test(before) && /^\s*(?:\|\s*"[^"]*"\s*)*,(?:[^()=]|\([^()]*\))*\)\s*(?:\||=>|if\b)/.test(after);
}

function chorded(clean, string) {
    const after = clean.slice(string.end, string.end + 80);
    const chord = after.match(/^\s*,\s*\(\s*(\w+)\s*,\s*(\w+)\s*,/);
    return Boolean(chord && (chord[1] === 'true' || chord[2] === 'true'));
}

function listKeysViolations(relative, content) {
    const source = serde.production(relative, content);
    if (!source || relative === OWNER || relative.startsWith(KEYMAP) || ELSEWHERE[relative]) return [];
    const { clean, skeleton } = source;
    if (!/\bqol_gpui\b|\bgpui\b/.test(skeleton) && !relative.startsWith(SHARED + '/')) return [];
    const allowed = ELSEWHERE_IDS[relative] || [];
    const found = new Map();
    const add = (index, what) => {
        const line = skeleton.slice(0, index).split('\n').length;
        if (!found.has(line)) found.set(line, { rule: 'list-keys', line, what, use: OWNED });
    };
    const binds = /\bBinding\s*\{/.test(skeleton);
    for (const string of source.strings) {
        if (binds && BOUND.test(string.value)) {
            const id = bindingOf(clean, string.start);
            if (!allowed.includes(id)) add(string.start, `binds ${string.value} by hand`);
            continue;
        }
        if (!HEARD.test(string.value) || !heard(source, string)) continue;
        if (chorded(clean, string) || /^\s*(?:secondary|\w+\.secondary\(\))\s*$/.test(guard(clean, string))) continue;
        add(string.start, `gives the ${string.value} key its own meaning in a list`);
    }
    for (const match of skeleton.matchAll(/\bKey::(?:UP|DOWN|UP_DOWN|PAGE_UP|PAGE_DOWN)\s*\.\s*matches\s*\(/g)) {
        add(match.index, 'reads a list key by hand');
    }
    for (const match of skeleton.matchAll(/\bListStep::(?:Up|Down|PageUp|PageDown|First|Last)\b/g)) {
        add(match.index, 'moves through a list by hand');
    }
    return [...found.values()].sort((a, b) => a.line - b.line);
}

module.exports = { TREE_RULES, OWNER, listKeysViolations };
