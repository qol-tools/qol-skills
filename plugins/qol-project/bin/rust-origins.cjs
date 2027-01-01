'use strict';

const OPENERS = { '(': ')', '[': ']', '{': '}' };
const KEEPS_SOURCE = new Set(
    ('iter into_iter iter_mut by_ref filter skip take take_while skip_while rev enumerate peekable copied cloned clone to_vec to_owned ' +
        'as_ref as_mut as_deref as_deref_mut as_slice unwrap unwrap_or_default unwrap_or expect flatten collect inspect step_by cycle ' +
        'values keys into_values into_keys drain chunks windows sum max min find find_map last first get nth split split_once lines chars ' +
        'borrow deref into ok partition sorted dedup fold position then then_some or or_else is_some_and').split(' '),
);
const PROJECTS = new Set(['flat_map', 'map_or', 'map_or_else', 'and_then']);
const WALKS = /^(?:iter|into_iter|values|keys)$/;
const WRAPS = /^(?:once|from|from_iter|repeat|new|with_capacity|default)$/;
const FIXED_RETURN = /&\s*'static\s*\[|^\s*\[[^\]]*;/;
const MAX_DEPTH = 12;
const NOTHING = { keys: new Set(), item: false, walked: false };

function closing(text, open) {
    const stack = [];
    for (let index = open; index < text.length; index++) {
        const char = text[index];
        if (OPENERS[char]) stack.push(OPENERS[char]);
        else if (char === stack[stack.length - 1]) {
            stack.pop();
            if (stack.length === 0) return index;
        }
    }
    return text.length;
}

function splitArgs(text) {
    const parts = [];
    let start = 0;
    let inParams = false;
    for (let index = 0; index < text.length; index++) {
        if (OPENERS[text[index]]) index = closing(text, index);
        else if (text[index] === '|') inParams = !inParams;
        else if (text[index] === ',' && !inParams) {
            parts.push(text.slice(start, index));
            start = index + 1;
        }
    }
    parts.push(text.slice(start));
    return parts.map(part => part.trim()).filter(Boolean);
}

function braceFrom(text, from, to) {
    for (let index = from; index < to; index++) {
        if (text[index] === '{') return index;
        if (OPENERS[text[index]]) index = closing(text, index);
    }
    return -1;
}

function inKeyword(text, from, to) {
    for (let index = from; index < to; index++) {
        if (text[index] === '{') return -1;
        if (OPENERS[text[index]]) index = closing(text, index);
        else if (/^in\b/.test(text.slice(index, index + 3)) && !/\w/.test(text[index - 1])) return index;
    }
    return -1;
}

function statementEnd(text, from, to) {
    for (let index = from; index < to; index++) {
        if (text[index] === ';') return index;
        if (OPENERS[text[index]]) index = closing(text, index);
    }
    return to;
}

function escapeRegex(text) {
    return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function paramNames(fn) {
    return splitArgs(fn.params.replace(/<[^<>]*(?:<[^<>]*>[^<>]*)*>/g, ''))
        .filter(param => !/^&?\s*(?:'\w+\s+)?(?:mut\s+)?self\b/.test(param))
        .map(param => (/^(?:mut\s+)?(\w+)\s*:/.exec(param) || [])[1] || '');
}

function withoutElse(text) {
    if (/^\s*(?:if|match)\b/.test(text)) return text;
    for (let index = 0; index < text.length; index++) {
        if (/^else\b/.test(text.slice(index, index + 5)) && !/\w/.test(text[index - 1] || '')) return text.slice(0, index);
        if (OPENERS[text[index]]) index = closing(text, index);
    }
    return text;
}

function tailOf(body) {
    let start = 0;
    for (let index = 0; index < body.length; index++) {
        if (body[index] === ';') start = index + 1;
        else if (OPENERS[body[index]]) index = closing(body, index);
    }
    let rest = body.slice(start).trim();
    while (/^(?:for|while|loop|if|match)\b/.test(rest)) {
        const open = braceFrom(rest, 0, rest.length);
        if (open < 0) return rest;
        let end = closing(rest, open);
        for (let more; (more = /^\s*else\b[^{]*\{/.exec(rest.slice(end + 1))); ) end = closing(rest, end + more[0].length);
        const after = rest.slice(end + 1).trim();
        if (!after || /^[.?]/.test(after)) return rest;
        rest = after;
    }
    return rest;
}

function join(values) {
    return {
        keys: new Set(values.flatMap(value => [...value.keys])),
        item: values.some(value => value.item),
        walked: values.some(value => value.walked),
    };
}

function substitute(keys, params, lookup) {
    return new Set(
        [...keys].flatMap(key => {
            const at = key.startsWith('arg:') ? params.indexOf(key.slice(4)) : -1;
            return at >= 0 && lookup(at) ? [...lookup(at)] : [key];
        }),
    );
}

class Origins {
    constructor(functions) {
        this.byName = new Map();
        for (const fn of functions) {
            if (!this.byName.has(fn.name)) this.byName.set(fn.name, []);
            this.byName.get(fn.name).push(fn);
        }
        this.busy = new Set();
        this.returns = new Map();
        this.answers = new Map();
        this.bindings = new Map();
    }

    of(fn, expression, at) {
        const spot = `${fn.file}:${fn.from}:${at}:${expression}`;
        if (!this.answers.has(spot)) this.answers.set(spot, [...this.value(fn, expression, at, 0).keys].sort());
        return this.answers.get(spot);
    }

    named(name, method, caller) {
        const all = (this.byName.get(name) || []).filter(fn => fn.method === method);
        const own = all.filter(fn => fn.file === caller.file);
        if (own.length === 1) return own[0];
        return all.length === 1 ? all[0] : null;
    }

    value(fn, expression, at, depth) {
        let text = expression.trim();
        for (let before; before !== text; ) {
            before = text;
            text = text.replace(/^(?:&\s*(?:mut\b)?|\*|move\b)\s*/, '').trim();
            const wrapped = text[0] === '(' && closing(text, 0) === text.length - 1 && splitArgs(text.slice(1, -1)).length === 1;
            if (wrapped) text = text.slice(1, -1).trim();
        }
        if (!text || depth > MAX_DEPTH) return NOTHING;
        if (/^(?:if|match)\b/.test(text)) return this.branches(fn, text, at, depth);
        if (/^(?:vec\s*!\s*)?\[/.test(text)) return this.follow(fn, NOTHING, text.slice(closing(text, text.indexOf('[')) + 1), at, depth);
        const range = /^(.*?)\.\.=?(.*)$/s.exec(text);
        if (range && /^(?:\w+)?$/.test(range[1].trim())) return this.rangeEnd(fn, range[2], at, depth);
        const head = /^(?:(?:\w+|<[^>]*>)\s*::\s*)*(\w+)\s*(!|\()?/.exec(text);
        if (!head || head[2] === '!') return NOTHING;
        if (head[2] === '(') return this.call(fn, head, text, at, depth);
        const tail = text.slice(head[0].length);
        const constant = /^[\dA-Z]/.test(head[1]) || head[0].includes('::');
        return this.follow(fn, constant ? NOTHING : this.bound(fn, head[1], at), tail, at, depth);
    }

    rangeEnd(fn, end, at, depth) {
        const counted = /^(.*)\.\s*len\s*\(\s*\)\s*$/s.exec(end);
        if (counted) return this.value(fn, counted[1], at, depth + 1);
        if (/^(?:\d\w*|[A-Z][A-Z0-9_]*)$/.test(end.trim())) return NOTHING;
        return this.value(fn, end, at, depth + 1);
    }

    call(fn, head, text, at, depth) {
        const open = head[0].length - 1;
        const end = closing(text, open);
        const args = splitArgs(text.slice(open + 1, end)).map(arg => this.value(fn, arg, at, depth + 1));
        const callee = this.named(head[1], false, fn);
        const wraps = /^[A-Z]/.test(head[1]) || (WRAPS.test(head[1]) && !callee);
        const start = callee && !wraps ? this.called(callee, args) : join(args);
        return this.follow(fn, start, text.slice(end + 1), at, depth);
    }

    follow(fn, start, text, at, depth) {
        let value = start;
        let index = 0;
        for (;;) {
            while (/\s/.test(text[index] || '')) index++;
            if (index >= text.length) return value;
            if (text[index] === '?') {
                index++;
                continue;
            }
            if (text[index] === '[') {
                index = closing(text, index) + 1;
                continue;
            }
            const step = /\.\s*(\w+)\s*(?:::\s*<[^(]*>\s*)?(\()?/y;
            step.lastIndex = index;
            const found = step.exec(text);
            if (!found) return value;
            index = step.lastIndex;
            const name = found[1];
            if (!found[2]) {
                if (!/^\d/.test(name) && !value.item) value = { keys: new Set([`.${name}`]), item: false, walked: false };
                continue;
            }
            const end = closing(text, index - 1);
            const args = text.slice(index, end);
            index = end + 1;
            value = this.step(fn, value, name, args, at, depth);
        }
    }

    step(fn, value, name, args, at, depth) {
        if (name === 'chain' || name === 'zip') return join([value, this.value(fn, args, at, depth + 1)]);
        if (WALKS.test(name)) return { ...value, walked: true };
        if (PROJECTS.has(name) || (name === 'map' && !value.walked)) {
            const closure = /\|\s*(?:&\s*)?(\w+)\s*\|\s*([^]*)$/.exec(args);
            const field = closure && new RegExp(`^(?:&\\s*)?${closure[1]}\\s*\\.\\s*(\\w+)\\b(?!\\s*\\()`).exec(closure[2].trim());
            return field && !value.item ? { ...value, keys: new Set([`.${field[1]}`]) } : value;
        }
        if (KEEPS_SOURCE.has(name) || value.item) return value;
        const callee = this.named(name, true, fn);
        return callee ? this.called(callee, splitArgs(args).map(arg => this.value(fn, arg, at, depth + 1))) : value;
    }

    called(callee, args) {
        if (FIXED_RETURN.test(callee.ret) || this.busy.has(callee)) return NOTHING;
        const returned = this.returned(callee);
        return { ...returned, keys: substitute(returned.keys, paramNames(callee), at => args[at]?.keys), item: false };
    }

    returned(fn) {
        if (this.returns.has(fn)) return this.returns.get(fn);
        this.busy.add(fn);
        const body = fn.text.slice(fn.from, fn.to);
        const early = [...body.matchAll(/\breturn\b/g)].map(found => body.slice(found.index + 6, statementEnd(body, found.index, body.length)));
        const value = join([tailOf(body), ...early].map(exit => this.value(fn, exit, fn.to, 0)));
        this.busy.delete(fn);
        this.returns.set(fn, value);
        return value;
    }

    branches(fn, text, at, depth) {
        const open = braceFrom(text, 0, text.length);
        if (open < 0) return NOTHING;
        const end = closing(text, open);
        const inside = text.slice(open + 1, end);
        const parts = [];
        if (/^match\b/.test(text)) {
            for (const arrow of inside.matchAll(/=>\s*/g)) {
                const start = arrow.index + arrow[0].length;
                parts.push(inside[start] === '{' ? tailOf(inside.slice(start + 1, closing(inside, start))) : splitArgs(inside.slice(start))[0] || '');
            }
        } else {
            parts.push(tailOf(inside));
            const other = /^\s*else\s*/.exec(text.slice(end + 1));
            const rest = other ? text.slice(end + 1 + other[0].length) : '';
            if (rest) parts.push(rest[0] === '{' ? tailOf(rest.slice(1, closing(rest, 0))) : rest);
        }
        return join(parts.map(part => this.value(fn, part, at, depth + 1)));
    }

    bound(fn, name, at) {
        const spot = `${fn.file}:${fn.from}:${name}:${at}`;
        if (name === 'self' || this.busy.has(spot)) return NOTHING;
        if (this.bindings.has(spot)) return this.bindings.get(spot);
        this.busy.add(spot);
        const nearest = [...this.loops(fn, name, at), ...this.closures(fn, name, at), ...this.lets(fn, name, at)].sort((a, b) => b.at - a.at)[0];
        const parameter = paramNames(fn).includes(name) ? { ...NOTHING, keys: new Set([`arg:${name}`]) } : NOTHING;
        const value = nearest ? nearest.value() : parameter;
        this.busy.delete(spot);
        this.bindings.set(spot, value);
        return value;
    }

    loops(fn, name, at) {
        const { text, from, to } = fn;
        const word = new RegExp(`\\b${escapeRegex(name)}\\b`);
        const found = [];
        for (const loop of text.slice(from, at).matchAll(/\bfor\b/g)) {
            const start = from + loop.index;
            const keyword = inKeyword(text, start + 3, at);
            if (keyword < 0 || !word.test(text.slice(start + 3, keyword))) continue;
            const open = braceFrom(text, keyword, to);
            if (open < 0 || at <= open || at > closing(text, open)) continue;
            found.push({ at: start, value: () => ({ ...this.value(fn, text.slice(keyword + 2, open), start, 1), item: true }) });
        }
        return found;
    }

    closures(fn, name, at) {
        const { text, from } = fn;
        const word = new RegExp(`\\b${escapeRegex(name)}\\b`);
        const found = [];
        for (const params of text.slice(from, at).matchAll(/\|([^|;{}]*)\|/g)) {
            const start = from + params.index;
            if (!word.test(params[1].replace(/:[^,]*/g, ''))) continue;
            const open = expressionStart(text, start, from, '') - 1;
            if (open < from || !'([{'.includes(text[open]) || at > closing(text, open)) continue;
            const method = /\.\s*\w+\s*$/.exec(text.slice(from, open));
            if (!method) continue;
            const dot = from + method.index;
            const receiver = text.slice(expressionStart(text, dot, from), dot);
            found.push({
                at: start,
                value: () => {
                    const value = this.value(fn, receiver, start, 1);
                    return { ...value, item: value.walked };
                },
            });
        }
        return found;
    }

    lets(fn, name, at) {
        const { text, from, to } = fn;
        const word = new RegExp(`\\b${escapeRegex(name)}\\b`);
        const found = [];
        for (const declared of text.slice(from, at).matchAll(/\blet\s+([^=;{]+?)(?<![=!<>])=(?!=)/g)) {
            const start = from + declared.index;
            const pattern = declared[1].replace(/(?<!:):(?!:)[^]*$/, '');
            if (!word.test(pattern)) continue;
            const source = start + declared[0].length;
            const conditional = /\b(?:if|while|&&)\s*$/.test(text.slice(Math.max(from, start - 12), start));
            const end = conditional ? braceFrom(text, source, to) : statementEnd(text, source, to);
            if (end < 0 || end > at || (conditional && at > closing(text, end))) continue;
            found.push({
                at: start,
                value: () => join([
                    this.value(fn, withoutElse(text.slice(source, end)), start, 1),
                    ...(/\bmut\b/.test(pattern) ? this.fills(fn, name, end, at) : []),
                ]),
            });
        }
        return found;
    }

    fills(fn, name, from, at) {
        const { text, to } = fn;
        const fill = new RegExp(`\\b${escapeRegex(name)}\\s*\\.\\s*(push|extend|insert|append)\\s*\\(`, 'g');
        return [...text.slice(from, at).matchAll(fill)].map(found => {
            const start = from + found.index;
            const open = start + found[0].length - 1;
            if (found[1] === 'extend' || found[1] === 'append') return this.value(fn, text.slice(open + 1, closing(text, open)), start, 1);
            for (const loop of text.slice(from, start).matchAll(/\bfor\b[^{;]*?\bin\b/g)) {
                const source = from + loop.index + loop[0].length;
                const body = braceFrom(text, source, to);
                if (body >= 0 && start > body && start < closing(text, body)) return this.value(fn, text.slice(source, body), source, 1);
            }
            return NOTHING;
        });
    }
}

function expressionStart(text, at, from, stops = ';,=') {
    let depth = 0;
    for (let index = at - 1; index >= from; index--) {
        const char = text[index];
        if (')]}'.includes(char)) depth++;
        else if (OPENERS[char]) {
            if (depth === 0) return index + 1;
            depth--;
        } else if (depth === 0 && stops.includes(char) && !(char === '=' && text[index + 1] === '=')) return index + 1;
    }
    return from;
}

module.exports = { OPENERS, Origins, braceFrom, closing, expressionStart, inKeyword, paramNames, splitArgs, substitute };
