'use strict';

const serde = require('./rust-serde.cjs');

const TREE_RULES = ['tile-letters'];
const DRAWN = 'libs/gpui/src/pictures/';
const OWNER = 'libs/gpui/src/settings_panel/components/tile.rs';
const WINDOWS = /^(?:apps|libs|plugins)\/(?!config\/|keyremap\/|template\/).+\.rs$/;
const APART = /(?:^|\/)(?:tests?|benches|examples)(?:\/|\.rs$)|_tests?\.rs$/;
const SPEC = /^letters:/;
const MADE = /\bletters_for\s*\(/g;
const USE = 'a picture: give the choice its own picture spec, an option found by a query the field\'s lookup_picture, and a plugin its mark ("mark:<name>"); only tile_arts(..) in settings_panel/components/tile.rs turns a name into letters, for a plugin from outside qol that brings no picture';

function tileLetterViolations(relative, content) {
    if (!WINDOWS.test(relative) || relative.startsWith(DRAWN) || relative === OWNER || APART.test(relative)) return [];
    const source = serde.production(relative, content);
    if (!source) return [];
    const { skeleton } = source;
    const found = new Map();
    const add = index => {
        const line = skeleton.slice(0, index).split('\n').length;
        if (!found.has(line)) found.set(line, { rule: 'tile-letters', line, what: 'draws letters where a picture belongs', use: USE });
    };
    for (const string of source.strings) if (SPEC.test(string.value)) add(string.start);
    for (const made of skeleton.matchAll(MADE)) add(made.index);
    return [...found.values()].sort((a, b) => a.line - b.line);
}

module.exports = { TREE_RULES, tileLetterViolations };
