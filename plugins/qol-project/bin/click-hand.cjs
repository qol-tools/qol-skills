'use strict';

const fs = require('node:fs');
const path = require('node:path');
const serde = require('./rust-serde.cjs');
const { OWNER, SHARED, called, walker } = require('./click-walk.cjs');
const { UNLIT } = require('./click-lift.cjs');

const TREE_RULES = ['click-hand'];
const SELECTS = [
    { path: 'libs/gpui/src/settings_panel/view/display_layout_card.rs', id: 'settings-display-layout-stage', why: 'a click moves the cursor to the stage and opens nothing' },
    { path: 'plugins/explorer/src/ui/view/list.rs', id: 'explorer-row', why: 'a click selects the entry, a double click opens it' },
    { path: 'plugins/explorer/src/ui/view/list.rs', id: 'explorer-cell', why: 'a click selects the entry, a double click opens it' },
    { path: 'plugins/explorer/src/ui/view/clash.rs', id: 'explorer-clash', why: 'a click moves the cursor to the row, its buttons choose' },
    { path: 'plugins/launcher/src/ui/flow_pane/mod.rs', id: 'launcher-flow-card', why: 'a click moves the cursor to the card, enter runs it' },
];
const HAND = 'kit.pointable(element, lift), kit.word_press(element), kit.highlight(row, selected) or kit.pressable(element)';
const ARROW = 'kit.lit(element, lift) or kit.highlight_pick(row, selected)';
const HANDS = called(['pointable', 'word_press', 'pressable', 'highlight', 'hint_press', 'hint_button', 'menu_row', 'button_ghost', 'button_solid', 'window_control', 'segment', 'action_circle']);
const BY_HAND = /\.\s*cursor_pointer\s*\(|\b(?:CursorStyle\s*::\s*)?PointingHand\b/g;
const types = (chain, _code, own) => /\.\s*cursor_text\s*\(/.test(own(chain));
const clicks = walker(HANDS, HANDS, types);

function setByHand(relative, content) {
    const source = serde.production(relative, content);
    if (!source || !/\bqol_gpui\b|\bgpui\b/.test(source.skeleton) && !relative.startsWith(SHARED + '/')) return [];
    return [...source.skeleton.matchAll(BY_HAND)].map(match => ({
        rule: 'click-hand',
        line: source.skeleton.slice(0, match.index).split('\n').length,
        what: 'sets the hand pointer by hand',
        use: 'the kit, which owns it: ' + HAND + ' when one click acts, ' + ARROW + ' when one click only selects',
    }));
}

function clickHandViolations(relative, content, root) {
    if (relative === OWNER || !root || !fs.existsSync(path.join(root, OWNER))) return [];
    const judged = clicks(relative, content, root).flatMap(click => {
        if (click.named(UNLIT)) return [];
        const shows = click.passes();
        if (click.named(SELECTS)) {
            return shows ? [{ rule: 'click-hand', line: click.line, what: 'shows the hand pointer, but one click only selects it', use: ARROW + ', which keep the arrow' }] : [];
        }
        return shows ? [] : [{
            rule: 'click-hand',
            line: click.line,
            what: 'takes a click but keeps the arrow pointer',
            use: HAND + ' when one click opens or does something; an element that one click only selects uses ' + ARROW + ' and is listed in SELECTS in bin/click-hand.cjs with its reason',
        }];
    });
    return [...setByHand(relative, content), ...judged];
}

module.exports = { TREE_RULES, SELECTS, clickHandViolations };
