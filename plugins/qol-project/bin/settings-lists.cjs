'use strict';

const fs = require('node:fs');
const path = require('node:path');

const serde = require('./rust-serde.cjs');
const { OPENERS, Origins, braceFrom, closing, expressionStart, inKeyword, paramNames, splitArgs, substitute } = require('./rust-origins.cjs');

const SECTION = 'qol-project:qol-gpui-theme, "One list per page"';
const SKIPPED_DIRS = new Set(['target', 'node_modules', '.git', 'vendor']);
const KIT = /\/libs\/gpui\/src\//;
const DRAWS_PAGE = /\bSettingsGroupHeader\b|\bSettingsRow\b|\bqol_config::pages\b/;
const SPEAKS_ROWS = /\bSettingsGroupHeader\b|\bqol_config::pages\b|\bqol_gpui::settings_panel\b/;
const ROW = /\b[A-Za-z_]*Row\s*(?:::\s*(?!header\b|Header\b)\w+|\{)/;
const BUILDS_ROW = /(?<![\w])[A-Za-z_]*Row\s*(?:::\s*(?!header\b)([a-z_]\w*)\s*\(|(?<!(?:struct|impl|for|->|&|mut)\s*[A-Za-z_]*Row\s*)\{)/y;
const ITERATES = /\.\s*(?:iter|into_iter|iter_mut|values|keys|drain|chunks|windows|split\w*|lines|by_ref)\s*\(|\.\.(?!\.)|\b(?:repeat|once|successors|from_fn)\s*\(/;
const APPENDS = /\.\s*(push|extend|insert|row|child|children|press\w*)\s*\(|&\s*mut\b|\bsheet\b|^\s*\|/;
const SHOWS_STATE = /^(?:value|toggle|check|feature|tag|qr|slider|dot|spinner|readout)$/;
const DRAWS_STATE = /\b(?:SettingsToggle|SettingsWell|SettingsTextField|SettingsKeyCombination|CompactSlider|settings_tag)\b/;
const ACTS = /^(?:press\w*|open|opens|replace|back|button|destroy|enter|launches|on_click)$/;
const ACTION_FIELD = /^(?:action|on_\w+|press\w*|opens?)$/;
const TYPES_TEXT = /\b(?:RowKind|Value)\s*::\s*(?:Field|Entry|Typing|Input)\b/;
const ENTRY_NAME = /^(?:add|lead)$/;
const ENTRY_KIND = /^\s*RowKind\s*::\s*(?:Add|Field)\b/;
const STACKS_PAGES = /\bdeck\s*::\s*render\s*\(/;
const STATIC_RETURN = /&\s*'static\s*\[|^\s*\[[^\]]*;[^\]]*\]/;
const MOST_ROWS = 3;

const crates = new Map();

function functionsIn(file, text) {
    const found = [];
    for (const declared of text.matchAll(/\bfn\s+([a-z_]\w*)/g)) {
        const open = paramsOpen(text, declared.index + declared[0].length);
        if (open < 0) continue;
        const end = closing(text, open);
        let body = end + 1;
        while (body < text.length && text[body] !== '{' && text[body] !== ';') {
            if (text[body] === '[') body = closing(text, body);
            body++;
        }
        if (text[body] !== '{') continue;
        const params = text.slice(open + 1, end);
        found.push({
            file,
            text,
            name: declared[1],
            at: declared.index,
            params,
            type: implementedType(text, declared.index),
            method: /^\s*(?:&\s*(?:'\w+\s+)?)?(?:mut\s+)?self\b/.test(params),
            ret: text.slice(end + 1, body).replace(/^\s*->/, '').trim(),
            from: body + 1,
            to: closing(text, body),
        });
    }
    return found;
}

function paramsOpen(text, from) {
    let at = from;
    if (text[at] === '<') {
        for (let depth = 0; at < text.length; at++) {
            if (text[at] === '<') depth++;
            else if (text[at] === '>' && text[at - 1] !== '-' && --depth === 0) break;
        }
        at++;
    }
    return text[at] === '(' ? at : -1;
}

function implementedType(text, at) {
    let name = '';
    for (const head of text.matchAll(/(?:^|\n)impl\b[^{;]*?(?:\bfor\s+)?(\w+)(?:<[^{]*>)?\s*\{/g)) {
        if (head.index >= at) break;
        name = closing(text, head.index + head[0].length - 1) > at ? head[1] : '';
    }
    return name;
}

function isForeign(page) {
    return page.lists.length > 1 || (page.lists.length > 0 && page.fixed > 0);
}

function withLists(known, added) {
    const lists = [...known];
    for (const key of added) {
        const parts = key.split('|');
        if (!lists.some(list => list.split('|').some(part => parts.includes(part)))) lists.push(key);
    }
    return lists.slice(0, 2).sort();
}

function addLists(page, known, added, at) {
    page.lists = withLists(known, added);
    if (page.lists.length > known.length) page.listAt = at;
}

function oneWalk(keys) {
    return keys.length > 0 ? [[...new Set(keys)].sort().join('|')] : [];
}

function emptyPage() {
    return { fixed: 0, fixedAt: 0, lists: [], listAt: 0, before: [] };
}

function editPages(state, edit) {
    const pages = {};
    for (const [name, page] of Object.entries(state.pages)) {
        pages[name] = { ...page };
        edit(pages[name], name);
    }
    return { ...state, pages };
}

function editPage(states, receiver, edit) {
    return states.map(state => {
        const target = state.pages[receiver] ? receiver : '';
        return editPages(state, (page, name) => {
            if (name === target) edit(page);
        });
    });
}

function distinct(states) {
    const seen = new Map();
    for (const state of states) {
        const shape = Object.entries(state.pages).map(([name, page]) => [
            name,
            page.fixed,
            page.lists.length > 1 ? 2 : page.lists,
            page.before.map(saved => [saved.fixed, saved.lists.length > 1 ? 2 : saved.lists]),
        ]);
        const key = JSON.stringify([state.claimed, shape]);
        if (!seen.has(key)) seen.set(key, state);
    }
    return [...seen.values()];
}

function keepPlainest(states) {
    for (const name of new Set(states.flatMap(state => Object.keys(state.pages)))) {
        const pages = states.map(state => state.pages[name]).filter(Boolean);
        const least = Math.min(...pages.map(page => page.fixed));
        for (const page of pages) page.fixed = least;
    }
}

function callsAfter(text, from, to) {
    const calls = [];
    const step = /\s*\.\s*([a-z_]\w*)\s*\(/y;
    for (let index = from; index < to; ) {
        step.lastIndex = index;
        const found = step.exec(text);
        if (!found) break;
        const open = index + found[0].length - 1;
        const end = closing(text, open);
        calls.push([found[1], text.slice(open + 1, end)]);
        index = end + 1;
    }
    return calls;
}

function isLiteralCommand(args) {
    const fields = args.map(arg => /^(\w+)\s*(?::([^]*))?$/.exec(arg)).filter(Boolean);
    if (fields.some(field => SHOWS_STATE.test(field[1]))) return false;
    return fields.some(field => ACTION_FIELD.test(field[1]) && (field[2] || '').trim() !== 'None');
}

function isCommand(text, at, open, from, end, mayBeAbsent) {
    const shut = closing(text, open);
    const args = splitArgs(text.slice(open + 1, shut));
    if (text[open] === '{') return isLiteralCommand(args);
    const calls = callsAfter(text, shut + 1, end);
    const wrapper = /(\w+)\s*\(\s*$/.exec(text.slice(Math.max(from, at - 60), at));
    if (wrapper) calls.push([wrapper[1], '']);
    const variable = /\blet\s+(?:mut\s+)?(\w+)\s*=\s*$/.exec(text.slice(Math.max(from, at - 80), at));
    if (variable) {
        const rest = text.slice(shut, end);
        for (const use of rest.matchAll(new RegExp(`\\b${variable[1]}\\b`, 'g'))) calls.push(...callsAfter(rest, use.index + use[0].length, rest.length));
        for (const use of rest.matchAll(new RegExp(`\\b(\\w+)\\s*\\(\\s*${variable[1]}\\b`, 'g'))) calls.push([use[1], '']);
    }
    const whole = text.slice(at, shut) + calls.map(call => call[1]).join(' ');
    if (TYPES_TEXT.test(whole)) return true;
    if (DRAWS_STATE.test(whole) || calls.some(([name]) => SHOWS_STATE.test(name))) return false;
    return mayBeAbsent || calls.some(([name]) => ACTS.test(name)) || (args.length > 2 && args[args.length - 1] !== 'None');
}

function matchArms(text, from, to) {
    const arms = [];
    for (let index = from; index < to; ) {
        let arrow = index;
        while (arrow < to && !text.startsWith('=>', arrow)) {
            if (OPENERS[text[arrow]]) arrow = closing(text, arrow);
            arrow++;
        }
        if (arrow >= to) break;
        let start = arrow + 2;
        while (/\s/.test(text[start])) start++;
        let end = start;
        if (text[start] === '{') {
            end = closing(text, start);
            arms.push([start + 1, end]);
            end++;
        } else {
            while (end < to && text[end] !== ',') {
                if (OPENERS[text[end]]) end = closing(text, end);
                end++;
            }
            arms.push([start, end]);
        }
        while (end < to && /[\s,]/.test(text[end])) end++;
        index = end;
    }
    return arms;
}

function walkedText(body) {
    const walked = [
        ...[...body.matchAll(/\bfor\b[^{;]*?\bin\b([^{]*)\{/g)].map(found => found[1]),
        ...[...body.matchAll(/([\w.()&\s]+?)\s*\.\s*(?:iter|into_iter|values|keys)\s*\(/g)].map(found => found[1]),
        ...[...body.matchAll(/\b(\w+)\s*\(([^()]*)\)\s*\.\s*(?:iter|into_iter)\s*\(/g)].map(found => found[2]),
    ];
    return walked.join(' ; ').replace(/\s+/g, '');
}

function standsInForList(body, walked, condition) {
    const test = condition.replace(/\s+/g, '');
    const isWalked = subject => new RegExp(`(?<![\\w.])${subject.replace(/\./g, '\\.')}(?!\\w)`).test(walked);
    const boundTo = name => {
        const declared = new RegExp(`\\blet\\s+(?:mut\\s+)?${name}\\s*=\\s*([^;]+);`).exec(body);
        return declared ? declared[1].replace(/\s+/g, '') : '';
    };
    const counted = name => {
        const first = boundTo(name);
        const through = /^(\w+)\./.exec(first);
        for (const source of [first, through ? boundTo(through[1]) : '']) {
            const length = /\b([\w.]+?)\.len\(\)/.exec(source);
            if (length) return length[1];
        }
        return '';
    };
    for (const found of test.matchAll(/!([\w.]+?)\.(?:iter\(\)\.any|contains)\(/g)) if (isWalked(found[1])) return true;
    for (const found of test.matchAll(/\b([\w.]+?)\.len\(\)>(?:\d+|[A-Z][A-Z0-9_]*)/g)) if (isWalked(found[1])) return true;
    for (const found of test.matchAll(/\b(\w+)(>|==)(\d+|[A-Z][A-Z0-9_]*)\b/g)) {
        const subject = counted(found[1]);
        if (subject && isWalked(subject) && (found[2] === '>' || found[3] === '0')) return true;
    }
    for (const found of test.matchAll(/(!?)\b([\w.]+?)(?:\.is_empty\(\)|\.len\(\)==0|\.is_none\(\)|\.is_some_and\(\|(\w+)\|\3\.is_empty\(\)\))/g)) {
        if (!found[1] && isWalked(found[2])) return true;
    }
    return false;
}

class Crate {
    constructor(functions, pageTypes, others) {
        this.functions = functions;
        this.pageTypes = pageTypes;
        this.byName = new Map();
        for (const fn of functions) this.register(fn);
        for (const fn of others) if (STATIC_RETURN.test(fn.ret)) this.register(fn);
        this.opensPage = new RegExp(`\\b(?:${[...pageTypes].join('|')})\\s*::\\s*new\\s*\\(`);
        this.summaries = new Map();
        this.origins = new Origins([...functions, ...others]);
    }

    register(fn) {
        if (!this.byName.has(fn.name)) this.byName.set(fn.name, []);
        this.byName.get(fn.name).push(fn);
    }

    find(caller, name, method, prefix) {
        let all = (this.byName.get(name) || []).filter(fn => fn.method === method);
        if (prefix && prefix !== 'Self') all = all.filter(fn => [path.basename(fn.file, '.rs'), path.basename(path.dirname(fn.file))].includes(prefix));
        const own = all.filter(fn => fn.file === caller.file);
        if (own.length === 1) return own[0];
        const near = all.filter(fn => path.dirname(fn.file) === path.dirname(caller.file));
        return near.length === 1 ? near[0] : null;
    }

    body(fn) {
        return fn.text.slice(fn.from, fn.to);
    }

    drawsGivenRows(fn) {
        return /&\s*(?:\[\s*)?(?:\w+\s*::\s*)*\w*Row\b/.test(fn.params);
    }

    returnsRow(fn) {
        if (this.drawsGivenRows(fn)) return false;
        return /\w*Row\b/.test(fn.ret) || (/AnyElement|\bDiv\b|IntoElement/.test(fn.ret) && ROW.test(this.body(fn)));
    }

    addsRow(fn) {
        return /&\s*mut\s+(?:\w+::)*\w+/.test(fn.params) && ROW.test(this.body(fn));
    }

    returnsPage(fn) {
        return !fn.method && [...this.pageTypes].some(type => new RegExp(`\\b${type}\\b`).test(fn.ret));
    }

    carriesRows(fn) {
        if (/\b\w*Row\b|\bGroup\b|\bAnyElement\b|\bDiv\b/.test(fn.ret)) return true;
        if (fn.method) return this.pageTypes.has(fn.type);
        return new RegExp(`&\\s*mut\\s+(?:${[...this.pageTypes].join('|')}|Group|Vec\\s*<[^>]*Row)\\b`).test(fn.params);
    }

    buildsRow(caller, text) {
        if (ROW.test(text)) return true;
        const byName = /^\s*(?:(\w+)\s*::\s*)?([a-z_]\w*)\s*$/.exec(text);
        if (byName) {
            const fn = this.find(caller, byName[2], false, byName[1]);
            return fn !== null && this.returnsRow(fn);
        }
        return [...text.matchAll(/(?:(\w+)\s*::\s*|(\.)\s*)?\b([a-z_]\w*)\s*\(/g)].some(call => {
            const fn = this.find(caller, call[3], Boolean(call[2]), call[1]);
            return fn !== null && (this.returnsRow(fn) || /:\s*(?:[\w:]+::)?Row\b/.test(fn.params) || this.addsRow(fn));
        });
    }

    holdsRows(fn, name) {
        if (new RegExp(`\\b${name}\\s*:\\s*&\\s*mut\\s+Vec\\s*<[^>]*Row\\b`).test(fn.params)) return true;
        return /Vec\s*<[^>]*\bRow\b/.test(fn.ret) && new RegExp(`(?:^|[;}])\\s*${name}\\s*$`).test(this.body(fn));
    }

    boundToRows(fn, text) {
        const name = /^\s*&?\s*(?:mut\s+)?(\w+)\s*$/.exec(text);
        const declared = name && new RegExp(`\\blet\\s+(?:mut\\s+)?${name[1]}\\b([^;]*);`).exec(this.body(fn));
        return Boolean(declared) && (/\bRow\b/.test(declared[1]) || this.buildsRow(fn, declared[1]));
    }

    fills(caller, receiver, fn) {
        const typed = receiver && new RegExp(`\\b${receiver}\\s*:\\s*([^,]+)`).exec(caller.params);
        return !typed || new RegExp(`\\b${fn.type}\\b`).test(typed[1]);
    }

    summary(fn) {
        if (this.summaries.has(fn)) return this.summaries.get(fn);
        this.summaries.set(fn, []);
        const body = this.body(fn);
        if (this.drawsGivenRows(fn) || STACKS_PAGES.test(body)) return [];
        const context = { fn, ends: [], skips: null, standIn: 0, mayBeAbsent: 0, walked: walkedText(body) };
        const last = this.walk(context, fn.from, fn.to, [{ claimed: null, pages: { '': emptyPage() } }]);
        const all = distinct([...context.ends, ...last]);
        this.summaries.set(fn, all);
        return all;
    }

    walk(context, from, to, given) {
        const { text } = context.fn;
        let states = given;
        for (let index = from; index < to; index++) {
            if (text[index] === '.') {
                const step = this.methodCall(context, index, from, states);
                if (step) [states, index] = step;
                continue;
            }
            if (!/[A-Za-z_]/.test(text[index]) || /\w/.test(text[index - 1] || ' ')) continue;
            states = this.fixedRow(context, index, from, to, states);
            const word = /^\w+/.exec(text.slice(index, index + 60))[0];
            if (word === 'return' || word === 'continue' || word === 'break') {
                let end = index;
                while (end < to && text[end] !== ';') {
                    if (OPENERS[text[end]]) end = closing(text, end);
                    end++;
                }
                const left = this.walk(context, index + word.length, Math.min(end, to), states);
                (word === 'return' ? context.ends : context.skips || context.ends).push(...left);
                return [];
            }
            const step = this.keyword(context, word, index, to, states) || this.functionCall(context, index, states);
            if (step) [states, index] = step;
            else index += word.length - 1;
        }
        return states;
    }

    fixedRow(context, index, from, to, states) {
        const { text, to: end } = context.fn;
        BUILDS_ROW.lastIndex = index;
        const built = BUILDS_ROW.exec(text);
        if (!built || context.standIn > 0 || ENTRY_NAME.test(built[1] || '')) return states;
        const open = index + built[0].length - 1;
        if (ENTRY_KIND.test(text.slice(open + 1, to)) || isCommand(text, index, open, from, end, context.mayBeAbsent > 0)) return states;
        const receiver = (/(\w+)\s*\.\s*\w+\s*\(\s*$/.exec(text.slice(Math.max(from, index - 60), index)) || [])[1] || '';
        return editPage(states, receiver, page => {
            page.fixed = Math.min(MOST_ROWS, page.fixed + 1);
            page.fixedAt ||= index;
        });
    }

    methodCall(context, index, from, states) {
        const { fn } = context;
        const { text } = fn;
        const call = /\.\s*([a-z_]\w*)\s*\(/y;
        call.lastIndex = index;
        const found = call.exec(text);
        if (!found) return null;
        const open = index + found[0].length - 1;
        const end = closing(text, open);
        const args = text.slice(open + 1, end);
        if (/^(?:map|filter_map|flat_map|for_each|map_while)$/.test(found[1])) {
            const before = text.slice(expressionStart(text, index, from), index);
            const lists = ITERATES.test(before) && this.buildsRow(fn, args) ? oneWalk(this.origins.of(fn, before, index)) : [];
            if (lists.length > 0) return [this.repeated(context, open + 1, end, states, index, lists), end];
        }
        const receiver = (/(\w+)\s*$/.exec(text.slice(from, index)) || [])[1] || '';
        const callee = this.find(fn, found[1], true);
        let after = this.walk(context, open + 1, end, states);
        if (callee && callee !== fn && this.carriesRows(callee) && !this.returnsPage(callee) && this.fills(fn, receiver, callee)) {
            after = this.applied(context, callee, receiver, index, splitArgs(args), after);
        }
        if (/^(?:extend|append)$/.test(found[1]) && this.holdsRows(fn, receiver) && !this.buildsRow(fn, args) && !this.boundToRows(fn, args)) {
            after = this.listed(after, receiver, oneWalk(this.origins.of(fn, args, index)), index);
        }
        return [after, end];
    }

    listed(states, receiver, lists, at) {
        if (lists.length === 0) return states;
        return editPage(states, receiver, page => {
            addLists(page, page.lists, lists, at);
        });
    }

    functionCall(context, index, states) {
        const { fn } = context;
        const call = /(?:(\w+)\s*::\s*)?([a-z_]\w*)\s*\(/y;
        call.lastIndex = index;
        const found = call.exec(fn.text);
        if (!found) return null;
        const open = index + found[0].length - 1;
        const end = closing(fn.text, open);
        const args = fn.text.slice(open + 1, end);
        const callee = this.find(fn, found[2], false, found[1]);
        const after = this.walk(context, open + 1, end, states);
        if (!callee || callee === fn || !this.carriesRows(callee) || this.returnsPage(callee)) return [after, end];
        const receiver = (/&\s*mut\s+(\w+)/.exec(args) || /^\s*(\w+)\s*,/.exec(args) || [])[1] || '';
        return [this.applied(context, callee, receiver, index, splitArgs(args), after), end];
    }

    applied(context, callee, receiver, at, args, states) {
        const params = paramNames(callee);
        const passed = list => oneWalk([...substitute(list.split('|'), params, slot => args[slot] && this.origins.of(context.fn, args[slot], at))]);
        const results = this.summary(callee);
        if (results.length === 0) return states;
        return distinct(
            results.flatMap(result => {
                const added = result.pages[''];
                const listed = this.listed(states, receiver, added.lists.flatMap(passed), at);
                if (added.fixed === 0 || context.standIn > 0) return listed;
                return editPage(listed, receiver, page => {
                    page.fixed = Math.min(MOST_ROWS, page.fixed + added.fixed);
                    page.fixedAt ||= at;
                });
            }),
        );
    }

    keyword(context, word, index, to, states) {
        if (word === 'let') return [this.claimed(context, index, states), index + 2];
        if (word === 'for') return this.forLoop(context, index, to, states);
        if (word === 'while' || word === 'loop') return this.whileLoop(context, index, word, to, states);
        if (word === 'if') return this.condition(context, index, to, states);
        if (word === 'match') return this.match(context, index, to, states);
        if (word !== 'else') return null;
        const open = braceFrom(context.fn.text, index + 4, to);
        if (open < 0) return null;
        const end = closing(context.fn.text, open);
        this.walk(context, open + 1, end, states);
        return [states, end];
    }

    claimed(context, index, states) {
        const binding = /let\s+(?:mut\s+)?(\w+)\s*(?::[^=;]+)?=\s*(\w+)\s*::\s*new\s*\(/y;
        binding.lastIndex = index;
        const found = binding.exec(context.fn.text);
        if (!found || !this.pageTypes.has(found[2])) return states;
        return states.map(state => {
            if (state.claimed === null) return { ...state, claimed: found[1] };
            return { ...state, pages: { ...state.pages, [found[1]]: emptyPage() } };
        });
    }

    forLoop(context, index, to, states) {
        const { fn } = context;
        const { text } = fn;
        const keyword = inKeyword(text, index + 3, to);
        const open = keyword < 0 ? -1 : braceFrom(text, keyword + 2, to);
        if (open < 0) return null;
        const end = closing(text, open);
        const before = this.walk(context, keyword + 2, open, states);
        const lists = oneWalk(this.origins.of(fn, text.slice(keyword + 2, open), index));
        if (lists.length === 0 || this.opensPage.test(text.slice(open + 1, end))) {
            return [distinct([...before, ...this.block(context, open + 1, end, before)]), end];
        }
        return [this.repeated(context, open + 1, end, before, index, lists), end];
    }

    whileLoop(context, index, word, to, states) {
        const { fn } = context;
        const open = braceFrom(fn.text, index + word.length, to);
        if (open < 0) return null;
        const end = closing(fn.text, open);
        const taken = [...fn.text.slice(index, end).matchAll(/([\w.]+)\s*\.\s*(?:len|next|pop|pop_front)\s*\(/g)];
        const keys = taken.flatMap(found => this.origins.of(fn, found[1], index));
        return [this.repeated(context, open + 1, end, states, index, keys.length > 0 ? oneWalk(keys) : ['loop']), end];
    }

    condition(context, index, to, states) {
        const { text } = context.fn;
        const body = this.body(context.fn);
        const out = [];
        let at = index;
        let complete = false;
        let rest = states;
        for (;;) {
            const open = braceFrom(text, at + 2, to);
            if (open < 0) return [rest, to];
            rest = this.walk(context, at + 2, open, rest);
            const end = closing(text, open);
            const other = /\s*else\s*(if\b|\{)/y;
            other.lastIndex = end + 1;
            const found = end + 1 < to ? other.exec(text) : null;
            const standIn = standsInForList(body, context.walked, text.slice(at + 2, open)) ? 1 : 0;
            const mayBeAbsent = found ? 0 : 1;
            context.standIn += standIn;
            context.mayBeAbsent += mayBeAbsent;
            out.push(...this.walk(context, open + 1, end, rest));
            context.standIn -= standIn;
            context.mayBeAbsent -= mayBeAbsent;
            at = end;
            if (!found) break;
            if (found[1] === 'if') {
                at = other.lastIndex - 2;
                continue;
            }
            at = closing(text, other.lastIndex - 1);
            out.push(...this.walk(context, other.lastIndex, at, rest));
            complete = true;
            break;
        }
        if (!complete) out.push(...rest);
        else if (/[(,]\s*$/.test(text.slice(Math.max(0, index - 20), index))) keepPlainest(out);
        return [distinct(out), at];
    }

    match(context, index, to, states) {
        const { text } = context.fn;
        const open = braceFrom(text, index + 5, to);
        if (open < 0) return null;
        const end = closing(text, open);
        const before = this.walk(context, index + 5, open, states);
        return [distinct(matchArms(text, open + 1, end).flatMap(([from, until]) => this.walk(context, from, until, before))), end];
    }

    block(context, from, to, states) {
        const outer = context.skips;
        context.skips = [];
        const last = this.walk(context, from, to, states);
        const all = distinct([...last, ...context.skips]);
        context.skips = outer;
        return all;
    }

    repeated(context, from, to, states, at, lists) {
        const body = context.fn.text.slice(from, to);
        const adds = this.buildsRow(context.fn, body) && (APPENDS.test(body) || !body.includes(';'));
        const receiver = (/(\w+)\s*\.\s*(?:push|extend|insert|row|press\w*)\s*\(/.exec(body) || /&\s*mut\s+(\w+)/.exec(body) || /\w+\s*\(\s*(\w+)\s*,/.exec(body) || [])[1] || '';
        const saved = states.map(state => editPages(state, page => {
            page.before = [...page.before, { fixed: page.fixed, fixedAt: page.fixedAt, lists: page.lists }];
        }));
        const after = this.block(context, from, to, saved).map(state => editPages(state, (page, name) => {
            const before = page.before[page.before.length - 1];
            page.before = page.before.slice(0, -1);
            if (!adds || name !== (state.pages[receiver] ? receiver : '')) return;
            page.fixed = before.fixed;
            page.fixedAt = before.fixedAt;
            addLists(page, before.lists, lists, at);
        }));
        return distinct([...states, ...after]);
    }

    mixedPages(fn) {
        return this.summary(fn).flatMap(state => Object.values(state.pages)).filter(isForeign);
    }

    calls(caller, callee) {
        if (callee === caller || this.returnsPage(callee)) return false;
        const body = this.body(caller);
        if (!new RegExp(`\\b${callee.name}\\s*\\(`).test(body)) return false;
        if (this.find(caller, callee.name, callee.method) === callee) return true;
        return callee.file !== caller.file && new RegExp(`\\b${path.basename(callee.file, '.rs')}\\s*::\\s*${callee.name}\\s*\\(`).test(body);
    }

    findings() {
        const mixed = this.functions.filter(fn => this.mixedPages(fn).length > 0);
        const builds = fn => /\b\w*Row\b|\bGroup\b/.test(fn.ret) || this.returnsPage(fn);
        const toldElsewhere = fn => mixed.some(other => {
            if (this.calls(fn, other)) return !this.calls(other, fn) && !(builds(fn) && other.file === fn.file);
            return other.file === fn.file && builds(other) && this.calls(other, fn);
        });
        return mixed.filter(fn => !toldElsewhere(fn)).map(fn => {
            const [worst] = this.mixedPages(fn).sort((a, b) => b.lists.length - a.lists.length || b.fixed - a.fixed);
            const at = (worst.lists.length > 1 ? worst.listAt : worst.fixedAt) || worst.fixedAt || fn.at;
            return { file: fn.file, line: fn.text.slice(0, at).split('\n').length, name: fn.name, lists: worst.lists, fixed: worst.fixed };
        });
    }
}

function rustFiles(dir) {
    return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
        const file = path.join(dir, entry.name);
        if (entry.isDirectory()) return SKIPPED_DIRS.has(entry.name) ? [] : rustFiles(file);
        return entry.name.endsWith('.rs') ? [file] : [];
    });
}

function sourceDirOf(file) {
    let dir = path.dirname(file);
    while (!fs.existsSync(path.join(dir, 'Cargo.toml'))) {
        if (path.dirname(dir) === dir) return null;
        dir = path.dirname(dir);
    }
    const source = path.join(dir, 'src');
    return file.startsWith(source + path.sep) ? source : null;
}

function crateFindings(sourceDir) {
    const files = rustFiles(sourceDir).map(file => ({ file, content: fs.readFileSync(file, 'utf8') }));
    if (!files.some(({ content }) => DRAWS_PAGE.test(content))) return [];
    const speaking = new Set(files.filter(({ content }) => SPEAKS_ROWS.test(content)).map(({ file }) => path.dirname(file)));
    const pageTypes = new Set(['Page']);
    const functions = [];
    const others = [];
    for (const { file, content } of files) {
        const skeleton = serde.production(file, content)?.skeleton;
        if (!skeleton) continue;
        const speaks = speaking.has(path.dirname(file));
        (speaks ? functions : others).push(...functionsIn(file, skeleton));
        if (!speaks) continue;
        for (const declared of skeleton.matchAll(/\bstruct\s+(\w+)[^{;]*\{([^}]*)\}/g)) if (/:\s*Page\b/.test(declared[2])) pageTypes.add(declared[1]);
    }
    return new Crate(functions, pageTypes, others).findings();
}

function named(list) {
    const parts = list.split('|').map(part => part.replace(/^(?:\.|arg:)/, ''));
    return `"${parts.join('" and "')}"`;
}

function reason(finding) {
    if (finding.lists.length > 1) return `fills one page from two lists, ${finding.lists.map(named).join(' and ')}`;
    return `puts a row that shows a value or a setting on the page that lists ${named(finding.lists[0])}`;
}

function findings(filePath) {
    const file = path.resolve(filePath);
    if (!file.endsWith('.rs') || KIT.test(file.split(path.sep).join('/'))) return [];
    const source = sourceDirOf(file);
    if (!source) return [];
    if (!crates.has(source)) crates.set(source, crateFindings(source));
    return crates.get(source).filter(finding => finding.file === file).map(finding => ({
        rule: 'page-list',
        line: finding.line,
        message: `Settings page mixes a list with other rows in ${path.basename(file)}: on line ${finding.line}, ${finding.name} ${reason(finding)}. A list that data fills has a page of its own, opened by one row that says how many it holds; beside it stand only rows that do something and notices that come and go.\n[qol-gpui-theme] move the list to its own page (${SECTION})`,
    }));
}

module.exports = { findings };
