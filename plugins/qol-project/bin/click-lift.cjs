'use strict';

const { called, closing, walker } = require('./click-walk.cjs');

const TREE_RULES = ['click-lift'];
const UNLIT = [
    { path: 'libs/gpui/src/confirmation/view.rs', id: 'qol-confirmation-backdrop', why: 'the empty room around a question, where a click cancels' },
    { path: 'libs/gpui/src/settings_panel/components/confirmation.rs', id: 'confirmation-backdrop', why: 'the empty room around a question, where a click cancels' },
    { path: 'libs/gpui/src/settings_panel/view/mod.rs', id: 'settings-rail-back', why: 'the dimmed rail behind a page card, where a click goes back' },
    { path: 'libs/gpui/src/toast/slab/view.rs', id: 'toast-fold', why: 'the empty room around an open pile, where a click folds it' },
];
const USE = 'kit.pointable(element) when a click acts, kit.highlight(row, selected) for a row that can be chosen, or kit.lit(element) and kit.highlight_pick(row, selected) where a click only selects; an empty area where a click only dismisses is listed in UNLIT in bin/click-lift.cjs with its reason';
const PARTS = called(['pointable', 'lit', 'highlight', 'highlight_pick', 'hint_press', 'hint_button', 'menu_row', 'button_ghost', 'button_solid', 'window_control', 'segment', 'action_circle']);

function follows(chain, _code, own) {
    for (const match of chain.matchAll(/\.\s*on_mouse_move\s*\(/g)) {
        const open = match.index + match[0].length - 1;
        if (/\.\s*(?:select|point)\s*\(/.test(chain.slice(open, closing(chain, open)))) return true;
    }
    return /\.\s*cursor_text\s*\(/.test(own(chain));
}

const clicks = walker(PARTS, PARTS, follows);

function clickLiftViolations(relative, content, root) {
    return clicks(relative, content, root)
        .filter(click => !click.named(UNLIT) && !click.passes())
        .map(({ line }) => ({ rule: 'click-lift', line, what: 'takes a click but does not light up under the pointer', use: USE }));
}

module.exports = { TREE_RULES, UNLIT, clickLiftViolations };
