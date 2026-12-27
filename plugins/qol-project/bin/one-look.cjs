#!/usr/bin/env node
'use strict';

const serde = require('./rust-serde.cjs');

const KIT_FILES = ['libs/gpui/src/kit.rs', 'libs/gpui/src/kit/', 'libs/gpui/src/deck.rs', 'libs/gpui/src/settings_panel/components/'];
const TEXT_FIELD_OWNER = 'libs/gpui/src/text_edit/';
const RING_FILES = ['libs/gpui/src/kit.rs', 'libs/gpui/src/kit/'];
const TREE_RULES = ['hidden-colour', 'text-field', 'kit-part', 'space-name'];

const COLOUR_USE = 'a named colour, shade or mix in qol_theme (libs/theme/src), read through kit.grounds.*, kit.washes.*, a semantic hue or a qol_theme constant';
const HEX = /\b0x([0-9a-fA-F_]+?)(?:_?u32)?\b/g;
const CHANNELS = /\b(Rgba|Hsla)\s*\{[^{}]*?\b[rgbhsl]\s*:\s*\d/g;
const COLOUR_CALL = /\b(?:(rgba?)\s*\(\s*[1-9]|(hsla)\s*\(\s*[\d.])/g;
const NAMED_COLOUR = /(?<![.\w])(?:gpui\s*::\s*)?(black|white|red|green|blue|yellow)\s*\(\s*\)/g;
const COLOUR_MATH = /(?<!\bfn\s+)\b(mix_rgb|scale_rgb|rgba_from_rgb)\b(?=\s*(?:\(|,|\}|;|as\b))/g;

const TEXT_FIELD_USE = 'TextFieldElement::on(ground) from qol_gpui::text_edit, which owns the cursor and selection look; qol_gpui::text_edit::CARET_WIDTH where a layout needs the width';
const CARET = /\bCaretStyle\b|\b(?:const|static)\s+\w*CARET\w*/g;

const KIT_PARTS = [
    [/\b(float_shadow|SHADOW_FLOAT)\b/g, 'casts the floating shadow itself', 'kit.menu(width), kit.window() or kit.floating(element) for a part above the window, kit.lifted(element) for a card inside it'],
    [/\b(raised_shadow|SHADOW_RAISED)\b/g, 'casts the raised shadow itself', 'kit.raised(element, strength)'],
    [/\b(FOCUS_RING_EDGE|FOCUS_RING_HALO)\b/g, 'draws its own focus ring', 'kit.focus_ring(ground, radius, border) or kit.ringed(element, ground, radius)', RING_FILES],
];

const SPACE_USE = 'px(qol_theme::SPACE_*)';
const SPACE_CALL = /\.(gap|gap_x|gap_y|p|px|py|pt|pb|pl|pr|m|mx|my|mt|mb|ml|mr)\s*\(\s*-?\s*(?:gpui\s*::\s*)?px\s*\(\s*(-?\s*\d[\d_]*(?:\.\d*)?)(?:_?f32)?\s*,?\s*\)\s*,?\s*\)/g;
const SPACE_REM = /\.(?:gap|gap_x|gap_y|p|px|py|pt|pb|pl|pr|m|mx|my|mt|mb|ml|mr)_(?:\d+(?:p\d)?|px)\s*\(\s*\)/g;
const SPACE_REMS = /\.(gap|gap_x|gap_y|p|px|py|pt|pb|pl|pr|m|mx|my|mt|mb|ml|mr)\s*\(\s*(?:gpui\s*::\s*)?rems\s*\(/g;
const SPACE_CONST = /\bconst\s+([A-Z0-9_]+)\s*:\s*(?:f32|f64|(?:gpui\s*::\s*)?Pixels)\s*=\s*(?:(?:gpui\s*::\s*)?px\s*\(\s*)?(-?\d[\d_]*(?:\.\d*)?)(?:_?f(?:32|64))?\s*\)?\s*;/g;
const SPACE_WORD = /(^|_)(PAD|PADDING|GAP|INSET|OUTSET|GUTTER|MARGIN|AIR)(_|$)/;
const SIZE_WORD = /WIDTH|HEIGHT|SIZE/;

function lineOf(code, index) {
    return code.slice(0, index).split('\n').length;
}

function isWindowCode(relative, code) {
    return /\bgpui\b|\bqol_gpui\b/.test(code) || /[/]src[/]ui[/]/.test(relative) || relative.startsWith('libs/gpui/src/');
}

function masks(code, match) {
    return /[&|^]\s*$/.test(code.slice(0, match.index)) || /^\s*[&|^]/.test(code.slice(match.index + match[0].length));
}

function colourRules(relative, code, at) {
    for (const match of relative.includes('/platform/') ? [] : code.matchAll(HEX)) {
        const digits = match[1].replace(/_/g, '');
        if (digits.length !== 6 && !(digits.length === 8 && !masks(code, match))) continue;
        at('hidden-colour', match.index, `writes the colour 0x${digits} here`, COLOUR_USE);
    }
    for (const match of code.matchAll(CHANNELS)) {
        at('hidden-colour', match.index, `builds a colour from numbers (${match[1]} { .. })`, COLOUR_USE);
    }
    for (const match of code.matchAll(COLOUR_CALL)) {
        at('hidden-colour', match.index, `writes a colour literal with ${match[1] ?? match[2]}(..)`, COLOUR_USE);
    }
    for (const match of code.matchAll(NAMED_COLOUR)) {
        at('hidden-colour', match.index, `takes gpui's own colour ${match[1]}()`, COLOUR_USE);
    }
    for (const match of code.matchAll(COLOUR_MATH)) {
        at('hidden-colour', match.index, `mixes a colour of its own with ${match[1]}`, COLOUR_USE);
    }
}

function textFieldRules(relative, code, at) {
    if (relative.startsWith(TEXT_FIELD_OWNER)) return;
    for (const match of code.matchAll(CARET)) {
        at('text-field', match.index, `draws its own text cursor (${match[0].replace(/\s+/g, ' ')})`, TEXT_FIELD_USE);
    }
}

function kitPartRules(relative, code, at) {
    for (const [pattern, what, use, owners = KIT_FILES] of KIT_PARTS) {
        if (owners.some(owner => relative.startsWith(owner))) continue;
        for (const match of code.matchAll(pattern)) at('kit-part', match.index, `${what} (${match[1]})`, use);
    }
}

function spaceRules(code, spaces, at) {
    for (const match of code.matchAll(SPACE_CALL)) {
        const value = Number(match[2].replace(/[\s_]/g, ''));
        if (value === 0) continue;
        at('space-name', match.index, `sets ${match[1]} to the bare number ${value}`, SPACE_USE);
    }
    for (const match of code.matchAll(SPACE_REM)) {
        at('space-name', match.index, `uses ${match[0].replace(/\s+/g, '')}, which hides its number`, SPACE_USE);
    }
    for (const match of code.matchAll(SPACE_REMS)) {
        at('space-name', match.index, `sets ${match[1]} in rems, which hides its number`, SPACE_USE);
    }
    for (const match of code.matchAll(SPACE_CONST)) {
        const value = Number(match[2].replace(/_/g, ''));
        if (!SPACE_WORD.test(match[1]) || SIZE_WORD.test(match[1]) || value === 0) continue;
        if (spaces.includes(Math.abs(value))) {
            at('space-name', match.index, `declares ${match[1]} = ${value}, a rung of the spacing ladder without its name`, 'the qol_theme::SPACE_* constant of that value');
        } else {
            at('spacing', match.index, `declares ${match[1]} = ${value}, which is not on the spacing ladder`, `a qol_theme::SPACE_* constant, the ladder ${JSON.stringify(spaces)}`);
        }
    }
}

function oneLookViolations(relative, content, ladders) {
    const code = serde.production(relative, content)?.skeleton;
    if (!code || !isWindowCode(relative, code)) return [];
    const found = [];
    const at = (rule, index, what, use) => found.push({ rule, line: lineOf(code, index), what, use });
    colourRules(relative, code, at);
    textFieldRules(relative, code, at);
    kitPartRules(relative, code, at);
    if (ladders) spaceRules(code, ladders.spaces, at);
    return found;
}

module.exports = { TREE_RULES, oneLookViolations };
