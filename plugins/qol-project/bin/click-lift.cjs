'use strict';

const { called, closing, walker } = require('./click-walk.cjs');

const TREE_RULES = ['click-lift'];
const UNLIT = [
    { path: 'libs/gpui/src/confirmation/view.rs', id: 'qol-confirmation-backdrop', why: 'the empty room around a question, where a click cancels' },
    { path: 'libs/gpui/src/settings_panel/components/confirmation.rs', id: 'confirmation-backdrop', why: 'the empty room around a question, where a click cancels' },
    { path: 'libs/gpui/src/settings_panel/view/mod.rs', id: 'settings-rail-back', why: 'the dimmed rail behind a page card, where a click goes back' },
    { path: 'libs/gpui/src/toast/slab/view.rs', id: 'toast-fold', why: 'the empty room around an open pile, where a click folds it' },
];
const USE = 'kit.pointable(element, lift) with the lift of the ground it sits on (kit.grounds.<ground>.lift), or kit.word_press(element) with kit.lit_words(..) for bare words, or kit.highlight(row, selected) for a row that can be chosen, or kit.lit and kit.highlight_pick where a click only selects; an empty area where a click only dismisses is listed in UNLIT in bin/click-lift.cjs with its reason';
const PARTS = called(['pointable', 'lit', 'word_press', 'highlight', 'highlight_pick', 'hint_press', 'hint_button', 'menu_row', 'button_ghost', 'button_solid', 'window_control', 'segment', 'action_circle']);
const LIFTS = new RegExp(PARTS.source + '|\\.\\s*hover\\s*\\(\\s*(?:move\\s*)?\\|');

function follows(chain, code, own) {
    for (const match of chain.matchAll(/\.\s*on_mouse_move\s*\(/g)) {
        const open = match.index + match[0].length - 1;
        if (/\.\s*(?:select|point)\s*\(/.test(chain.slice(open, closing(chain, open)))) return true;
    }
    if (/\.\s*cursor_text\s*\(/.test(own(chain))) return true;
    const group = /\.\s*group\s*\(\s*([A-Z]\w*)\s*\)/.exec(own(chain))?.[1];
    return Boolean(group) && [...code.matchAll(/\brevealed_by\s*\(/g)].some(match => {
        const open = match.index + match[0].length - 1;
        return new RegExp(',\\s*' + group + '\\s*,?\\s*$').test(code.slice(open + 1, closing(code, open)));
    });
}

const clicks = walker(PARTS, LIFTS, follows);

function clickLiftViolations(relative, content, root) {
    return clicks(relative, content, root)
        .filter(click => !click.named(UNLIT) && !click.passes())
        .map(({ line }) => ({ rule: 'click-lift', line, what: 'takes a click but does not light up under the pointer', use: USE }));
}

module.exports = { TREE_RULES, UNLIT, clickLiftViolations };
