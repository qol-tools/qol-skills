'use strict';

const serde = require('./rust-serde.cjs');
const { OWNER, SHARED, closing, functions } = require('./click-walk.cjs');
const { FIELD, deaf, heard, reach, textHandlers } = require('./type-caret.cjs');

const TREE_RULES = ['type-select'];
const TYPED = /\b(?:text_edit|TextField|TextFieldElement|PlaceCaret|typed_line)\b/;
const LETTER_ONLY = /\bFn\s*\(\s*&\s*usize\s*,\s*&\s*mut\s+(?:\w+::)?Window\s*,\s*&\s*mut\s+(?:\w+::)?App\s*\)/g;
const MOUSE = /\.\s*(?:on_click|on_mouse_down|on_mouse_up|on_mouse_move|on_drag_move|on_mouse_event|on_any_mouse_down|on_mouse_up_out|on_mouse_down_out|capture_any_mouse_down|capture_any_mouse_up)\s*(?:::\s*<[^(]*>\s*)?\(/g;
const READS = /\b(?:click_count|modifiers|shift|position|dragging|pressed_button)\b/;
const NAMED = /\b(?:Self|\w+View)\s*::\s*([a-z_]\w*)\b/g;
const SELECTS = /\b\w*(?:field|query|text|word|edit|name|filter)\s*(?:\(\s*\)\s*)?\.\s*(?:(?:select_all|select_word|select_line|select_range|clear_selection)\s*\(|move_(?:left|right|home|end)\s*\(\s*(?!false\b)\w)/;
const DEPTH = 3;
const OWNED = 'TextFieldElement::render(on_press, shell), typed_line(text, on_press, shell) or SettingsTextField::live(field, ground, kit, on_press); the handler hands the whole TextPress on to TextField::press_text(press), which knows a drag, a double click, a triple click and shift';

function handsOn(text) {
    const event = heard(text);
    return !event || new RegExp('[(,]\\s*' + event.name + '\\s*[,)]').test(event.body);
}

function typeSelectViolations(relative, content, root) {
    const source = serde.production(relative, content);
    if (!source || relative === OWNER) return [];
    const code = source.skeleton;
    if (!/\bqol_gpui\b|\bgpui\b/.test(code) && !relative.startsWith(SHARED + '/')) return [];
    const found = new Map();
    const add = (index, what) => {
        const line = code.slice(0, index).split('\n').length;
        if (!found.has(line)) found.set(line, { rule: 'type-select', line, what, use: OWNED });
    };
    const nameAt = match => match.index + match[0].search(/\w/);
    if (TYPED.test(code)) for (const match of code.matchAll(LETTER_ONLY)) add(match.index, 'hears only which letter was clicked, so a drag, a double click and shift select nothing');
    if (relative.startsWith(FIELD)) return [...found.values()];
    const fns = functions(code);
    for (const { match, text } of textHandlers(relative, code, root, fns)) {
        if (!deaf(text) && !handsOn(text)) add(nameAt(match), 'takes a click in typed text apart instead of handing it on, so a drag, a double click and shift select nothing');
    }
    for (const match of code.matchAll(MOUSE)) {
        const open = match.index + match[0].length - 1;
        const text = code.slice(open + 1, closing(code, open));
        const named = [...text.matchAll(NAMED)].flatMap(([, name]) => fns.filter(fn => fn.name === name).map(fn => fn.body));
        if (!READS.test([text, ...named].join('\n'))) continue;
        if (SELECTS.test(reach(text, fns, DEPTH, new Set()))) add(nameAt(match), 'selects typed text from the mouse by hand');
    }
    return [...found.values()].sort((a, b) => a.line - b.line);
}

module.exports = { TREE_RULES, typeSelectViolations };
