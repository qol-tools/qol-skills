'use strict';

const serde = require('./rust-serde.cjs');
const { OWNER, closing } = require('./click-walk.cjs');

const TREE_RULES = ['hover'];
const WAKES = [
    { path: 'libs/gpui/src/settings_panel/components/choice_value.rs', why: 'the chosen picture wakes and the open arrow steps with its row; neither is a box' },
];
const WATCHES = [
    { path: 'libs/gpui/src/settings_panel/number_slider/track.rs', why: 'the slider thumb glows while the pointer can grab it' },
    { path: 'libs/gpui/src/toast/slab/view.rs', why: 'a pile stays open and its clocks stop while the pointer is on it' },
    { path: 'plugins/shot/src/ui/pinned.rs', why: 'the controls lie over the user\'s own picture and leave it clear without the pointer' },
];
const STYLED = /(?:\.|::)\s*((?:group_)?hover)\s*\(/g;
const RELIT = /(?:\.|::)\s*relight\s*\(/g;
const WATCHED = /(?:\.|::)\s*on_hover\s*\(/g;
const BOX = /\.\s*(?:bg|background|border(?:_\w+)?|shadow(?:_\w+)?|rounded(?:_\w+)?|outline)\b|\b(?:background|border_color|border_widths|box_shadow)\s*=/;
const USE = 'kit.pointable(element) when a click acts, kit.lit(element) when it only selects; both light the words and icons inside and leave every box as it is';

function hoverViolations(relative, content) {
    const source = serde.production(relative, content);
    if (!source) return [];
    const code = source.skeleton;
    const found = [];
    const add = (match, what, use) => found.push({
        rule: 'hover',
        line: code.slice(0, match.index + match[0].search(/\w/)).split('\n').length,
        what,
        use,
    });
    const owner = relative === OWNER;
    const listed = list => list.some(entry => entry.path === relative);
    for (const match of code.matchAll(STYLED)) {
        if (!owner && !listed(WAKES)) {
            add(match, 'styles its own hover', USE);
            continue;
        }
        const open = match.index + match[0].length - 1;
        const style = code.slice(open, closing(code, open));
        if (BOX.test(style) || owner && !/\.\s*relight\s*\(/.test(style)) add(match, 'changes a box under the pointer', USE);
    }
    if (!owner) for (const match of code.matchAll(RELIT)) add(match, 'picks its own lit colours', USE);
    if (!listed(WATCHES)) for (const match of code.matchAll(WATCHED)) {
        add(match, 'follows the pointer by hand', USE + '; an element that needs the pointer for something else than its look is listed in WATCHES in bin/hover-words.cjs with its reason');
    }
    return found;
}

module.exports = { TREE_RULES, WAKES, WATCHES, hoverViolations };
