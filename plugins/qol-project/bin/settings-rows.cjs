'use strict';

const path = require('node:path');

const rustCfg = require('./rust-cfg.cjs');
const serde = require('./rust-serde.cjs');

const SCOPES = ['libs/gpui/src/settings_panel/', 'apps/tray/src/settings_surface/'];
const OWNER = 'libs/gpui/src/settings_panel/components/row.rs';
const SECTION = 'qol-project:qol-arch-code, "Enforcement: settings row pointer"';
const CONSTRUCTOR = /(?<![\w$])SettingsRow\s*::\s*([a-z_]\w*)\s*\(/y;
const LET = /let\s+(?:mut\s+)?([A-Za-z_]\w*)\s*(?::[^=;]*)?=(?!=)/y;
const METHOD = /\s*(?:\?\s*)?\.\s*([A-Za-z_]\w*)\s*(?:::\s*<[^()]*>\s*)?\(/y;
const BUILDER_FN = /->\s*SettingsRow\s*(?:where[^{]*)?$/;
const WORD_CHAR = /[\w$]/;
const POINTER_METHODS = new Set(['on_click', 'readout']);
const OPENERS = { '(': ')', '[': ']', '{': '}' };

function slashed(filePath) {
    return path.resolve(filePath).split(path.sep).join('/');
}

function inScope(filePath) {
    const file = slashed(filePath);
    if (file.endsWith(`/${OWNER}`)) return false;
    return SCOPES.some(scope => file.includes(`/${scope}`));
}

function closingIndex(text, open) {
    const stack = [];
    for (let index = open; index < text.length; index++) {
        const char = text[index];
        if (OPENERS[char]) stack.push(OPENERS[char]);
        else if (char === stack[stack.length - 1]) {
            stack.pop();
            if (stack.length === 0) return index;
        }
    }
    return -1;
}

function chainTakesPointer(skeleton, from) {
    let at = from;
    for (;;) {
        METHOD.lastIndex = at;
        const method = METHOD.exec(skeleton);
        if (!method) return false;
        if (POINTER_METHODS.has(method[1])) return true;
        const close = closingIndex(skeleton, method.index + method[0].length - 1);
        if (close < 0) return false;
        at = close + 1;
    }
}

function constructorEnd(skeleton, open) {
    const close = closingIndex(skeleton, open);
    return close < 0 ? skeleton.length : close + 1;
}

function statementEnd(skeleton, from, depth) {
    let level = depth;
    for (let index = from; index < skeleton.length; index++) {
        const char = skeleton[index];
        if (OPENERS[char]) level++;
        else if (char === '}' || char === ')' || char === ']') {
            level--;
            if (level < 0) return -1;
        } else if (char === ';' && level === 0) return index;
    }
    return -1;
}

function laterPointer(skeleton, name, from, to) {
    let depth = 0;
    for (let index = from; index < to; index++) {
        const char = skeleton[index];
        if (char === '{') depth++;
        else if (char === '}') depth--;
        else if (depth === 0 && skeleton.startsWith(name, index)) {
            const before = index === 0 ? ' ' : skeleton[index - 1];
            const after = skeleton[index + name.length] || ' ';
            if (WORD_CHAR.test(before) || before === '.' || before === ':' || WORD_CHAR.test(after)) continue;
            if (chainTakesPointer(skeleton, index + name.length)) return true;
        }
    }
    return false;
}

function constructorSites(skeleton) {
    const sites = [];
    const stack = [{ open: '', index: -1, name: null, builder: false }];
    for (let index = 0; index < skeleton.length; index++) {
        const char = skeleton[index];
        const top = stack[stack.length - 1];
        if (OPENERS[char]) {
            const builder = char === '{' && BUILDER_FN.test(skeleton.slice(Math.max(0, index - 200), index).trimEnd());
            stack.push({ open: char, index, name: null, builder });
            continue;
        }
        if (char === '}' || char === ')' || char === ']') {
            if (stack.length > 1) stack.pop();
            continue;
        }
        if (char === ';') {
            top.name = null;
            continue;
        }
        if (WORD_CHAR.test(char) && !(index > 0 && WORD_CHAR.test(skeleton[index - 1]))) {
            const braced = top.open === '' || top.open === '{';
            if (braced && skeleton.startsWith('let', index)) {
                LET.lastIndex = index;
                const declared = LET.exec(skeleton);
                if (declared) top.name = declared[1];
            }
            if (char === 'S') {
                CONSTRUCTOR.lastIndex = index;
                const match = CONSTRUCTOR.exec(skeleton);
                if (match) sites.push({ index, name: match[1], open: index + match[0].length - 1, frames: stack.map(frame => ({ ...frame })) });
            }
        }
    }
    return sites;
}

function bindings(skeleton, site) {
    const bound = [];
    let exempt = false;
    for (let level = site.frames.length - 1; level >= 0; level--) {
        const frame = site.frames[level];
        if (frame.open === '(' || frame.open === '[') break;
        if (frame.builder) exempt = true;
        if (!frame.name) continue;
        const end = statementEnd(skeleton, site.index, site.frames.length - 1 - level);
        if (end < 0) continue;
        const blockEnd = frame.index < 0 ? skeleton.length : closingIndex(skeleton, frame.index);
        bound.push({ name: frame.name, from: end + 1, to: blockEnd < 0 ? skeleton.length : blockEnd });
    }
    return { bound, exempt };
}

function findings(filePath, content) {
    if (!filePath.endsWith('.rs') || !content || !inScope(filePath)) return [];
    const code = serde.production(path.resolve(filePath), content);
    if (!code) return [];
    const skeleton = code.skeleton;
    const starts = rustCfg.lineStarts(content);
    const base = path.basename(filePath);
    const found = [];
    for (const site of constructorSites(skeleton)) {
        if (chainTakesPointer(skeleton, constructorEnd(skeleton, site.open))) continue;
        const { bound, exempt } = bindings(skeleton, site);
        if (exempt || bound.some(binding => laterPointer(skeleton, binding.name, binding.from, binding.to))) continue;
        let line = 1;
        for (let index = 0; index < starts.length && starts[index] <= site.index; index++) line = index + 1;
        found.push({
            rule: 'row-pointer',
            line,
            message: `Settings row without a mouse in ${base}: on line ${line}, SettingsRow::${site.name}(..) is never given .on_click(..) or .readout(). A settings row takes the mouse: give it .on_click(..), or .readout() when the keyboard cannot select it either. The call goes in the row's own method chain or in a later statement of the same block; one attached inside an if does not count, because the row must always take the click.\n[qol-arch-code] fix it in this edit (${SECTION})`,
        });
    }
    return found;
}

module.exports = { findings, inScope };
