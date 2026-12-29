'use strict';

const path = require('node:path');

const rust = require('./rust-serde.cjs');

const PAGE_DIR = 'apps/tray/src/features/plugin_store/server/settings';
const PAGE_HOST = 'apps/tray/src/settings_surface';
const MIGRATIONS = 'libs/migrations';
const CONFIG_PART = /^(?:config|settings)$/;
const CHECK_ONLY = /^(?:validate|normali[sz]e|saniti[sz]e|check|clamp|migrate|default|fmt|eq|ne|cmp|partial_cmp|hash|clone|save|store|write|serialize)(?:_|$)/;
const WRITER = /^(?:set|save|store|write|reset|update)(?:_|$)/;
const KEY_WRITES = new Set(['insert', 'remove', 'contains_key']);
const NOT_CALLS = new Set(['if', 'while', 'for', 'match', 'return', 'in', 'fn', 'let', 'move', 'as', 'loop', 'else', 'where', 'impl', 'dyn', 'pub', 'crate', 'super', 'mut', 'ref', 'break', 'await', 'unsafe']);
const ROOTS = new Set(['crate', 'super', 'self', 'Self']);

const STORED_KEY = /^(?!LEGACY_)[A-Z0-9_]+_KEY$/;

const FIELD_USE = /\.\s*(?:r#)?([a-z_][a-z0-9_]*)\b(?!\s*(?:\(|::|=(?!=)|!(?!=)))/g;
const CALL = /(\.\s*)?((?:\b[A-Za-z_]\w*\s*::\s*)*)\b([a-z_]\w*)\s*(?:::\s*<[^<>()]*(?:<[^<>()]*>[^<>()]*)*>\s*)?\(/g;
const PATH_VALUE = /((?:\b[A-Za-z_]\w*\s*::\s*)+)([a-z_]\w*)\b(?!\s*(?:\(|::|!|<))/g;
const BARE_VALUE = /[(,]\s*([a-z_]\w*)\s*(?=[,)])/g;
const CONSTANT_ARGUMENT = /(?:([a-z_]\w*)\s*)?\(\s*(?:[^()[\]{}]*,\s*)?((?:\w+\s*::\s*)*)([A-Z][A-Z0-9_]*[A-Z0-9])\s*(?=[,)])/g;
const PATTERN_AHEAD = /^\s*(?:=(?!=)|=>|\||\bif\b|\bin\b|:)/;

function segmentsOf(qualifier) {
    return (qualifier ?? '').split('::').map(part => part.trim()).filter(Boolean);
}

function matches(pattern, text) {
    return [...text.matchAll(new RegExp(pattern.source, pattern.flags))];
}

function splitTop(body) {
    const parts = [];
    let depth = 0;
    let start = 0;
    for (let i = 0; i <= body.length; i++) {
        const c = body[i];
        if (c === '{' || c === '(' || c === '[') depth++;
        else if (c === '}' || c === ')' || c === ']') depth--;
        if (i === body.length || (c === ',' && depth === 0)) {
            if (body.slice(start, i).trim()) parts.push(body.slice(start, i));
            start = i + 1;
        }
    }
    return parts;
}

function braces(text) {
    const found = [];
    for (const match of matches(/\b([A-Z]\w*)\s*\{/g, text)) {
        const before = text.slice(Math.max(0, match.index - 120), match.index);
        if (/(?:\b(?:struct|enum|union|impl|trait|for)\s+|->\s*(?:[\w:]+::)?)$/.test(before) || /\b(?:struct|enum|union|impl|trait)\b[^;{}()]*$/.test(before)) continue;
        const open = match.index + match[0].length - 1;
        const close = rust.matchForward(text, open);
        found.push({ name: match[1], body: text.slice(open + 1, close), isPattern: PATTERN_AHEAD.test(text.slice(close + 1, close + 12)) || /\blet\s+(?:[\w:]+::)?$/.test(before) });
    }
    return found;
}

function fieldUses(text) {
    const uses = new Set(matches(FIELD_USE, text).map(match => match[1]));
    for (const brace of braces(text)) {
        if (!brace.isPattern) continue;
        for (const part of splitTop(brace.body)) {
            const head = /^\s*(?:ref\s+)?(?:mut\s+)?(?:r#)?([a-z_]\w*)\s*(?::\s*(?!_\s*$)|$)/.exec(part);
            if (head) uses.add(head[1]);
        }
    }
    return uses;
}

function callsIn(text) {
    const calls = new Set();
    for (const match of matches(CALL, text)) {
        const [, dot, qualifier, name] = match;
        if (!qualifier && NOT_CALLS.has(name)) continue;
        if (/\bfn\s+$/.test(text.slice(Math.max(0, match.index - 12), match.index))) continue;
        const segments = segmentsOf(qualifier);
        calls.add(dot && !segments.length ? `.${name}` : [...segments.slice(-1), name].join('::'));
    }
    for (const match of matches(PATH_VALUE, text)) calls.add([...segmentsOf(match[1]).slice(-1), match[2]].join('::'));
    return calls;
}

function constantsPassed(text) {
    const passed = new Set();
    for (const match of matches(CONSTANT_ARGUMENT, text)) if (!KEY_WRITES.has(match[1]) && STORED_KEY.test(match[3])) passed.add(match[3]);
    return passed;
}

function implBlocks(text) {
    const blocks = [];
    for (const match of matches(/\bimpl\b/g, text)) {
        const open = text.indexOf('{', match.index);
        if (open < 0) continue;
        const head = text.slice(match.index + 4, open);
        if (/[;()=]/.test(head.replace(/\([^()]*\)/g, ''))) continue;
        const subject = head.replace(/\bwhere\b[\s\S]*$/, '').split(/\bfor\b/).pop();
        const owner = /(?:^|::|\s|>)\s*([A-Z]\w*)/.exec(subject.replace(/^\s*<[^{]*?>\s*(?=[A-Z])/, ' '))?.[1];
        if (owner) blocks.push({ owner, start: open, end: rust.matchForward(text, open) });
    }
    return blocks;
}

function bodyStart(text, from) {
    let depth = 0;
    for (let i = from; i < text.length; i++) {
        const c = text[i];
        if (c === '(' || c === '[') depth++;
        else if (c === ')' || c === ']') depth--;
        else if (depth === 0 && c === '{') return i;
        else if (depth === 0 && c === ';') return -1;
    }
    return -1;
}

function functionsIn(text) {
    const blocks = implBlocks(text);
    const found = [];
    for (const match of matches(/\bfn\s+([a-z_]\w*)/g, text)) {
        const paren = text.indexOf('(', match.index + match[0].length);
        if (paren < 0) continue;
        const parenEnd = rust.matchForward(text, paren);
        const open = bodyStart(text, parenEnd + 1);
        if (open < 0) continue;
        const params = splitTop(text.slice(paren + 1, parenEnd));
        const owner = blocks.filter(block => block.start < match.index && match.index < block.end).pop()?.owner ?? null;
        const own = params.filter(param => !/^\s*(?:&\s*)?(?:'\w+\s+)?(?:mut\s+)?self\b/.test(param));
        found.push({ name: match[1], owner, method: own.length < params.length, params: own.length, body: text.slice(open + 1, rust.matchForward(text, open)) });
    }
    return found;
}

function fileUse(skeleton) {
    return {
        uses: [...fieldUses(skeleton)],
        calls: [...callsIn(skeleton)],
        passed: [...constantsPassed(skeleton)],
        defs: [...new Set(functionsIn(skeleton).map(fn => fn.name))],
    };
}

function keepsEveryUse(before, after) {
    if (before === null) return true;
    const kept = fileUse(rust.lexRust(after).skeleton);
    const had = fileUse(rust.lexRust(before).skeleton);
    return Object.keys(had).every(kind => {
        const now = new Set(kept[kind]);
        return had[kind].every(name => now.has(name));
    });
}

function modulePath(file) {
    const parts = file.replace(/^.*?\/src\//, '').replace(/\.rs$/, '').split('/');
    if (['mod', 'lib', 'main'].includes(parts[parts.length - 1])) parts.pop();
    return parts;
}

function moduleName(file) {
    const parts = modulePath(file);
    return parts[parts.length - 1] ?? file.split('/src/')[0].split('/').pop();
}

function isConfigCode(file) {
    return modulePath(file).some(part => CONFIG_PART.test(part));
}

function crateDir(file) {
    return file.split('/src/')[0];
}

function sourceOf(repo, file) {
    return repo.memo(`source:${file}`, () => {
        const text = repo.read(file);
        return text === null ? null : rust.production(file, text);
    });
}

function functionsOf(repo, file) {
    return repo.memo(`functions:${file}`, () => {
        const lexed = sourceOf(repo, file);
        return lexed ? functionsIn(lexed.skeleton) : [];
    });
}

function callsMatch(calls, fn, definer, file, imports) {
    if (calls.has(`${fn.owner ?? moduleName(definer)}::${fn.name}`)) return true;
    if (fn.method && calls.has(`.${fn.name}`)) return true;
    if (fn.owner) return false;
    if (calls.has(`super::${fn.name}`) && file.startsWith(`${path.posix.dirname(definer)}/`)) return true;
    return calls.has(fn.name) && crateDir(file) === crateDir(definer) && imports(file, moduleName(definer), fn.name);
}

function importedIn(repo) {
    return (file, module, name) => {
        const lexed = sourceOf(repo, file);
        return lexed !== null && matches(/\buse\s+[^;]*;/g, lexed.skeleton).some(match => new RegExp(`\\b${module}\\s*::[^;]*(?:\\b${name}\\b|\\*)`).test(match[0]));
    };
}

function localCalls(fn, all) {
    const calls = callsIn(fn.body);
    const passed = new Set(matches(BARE_VALUE, fn.body).map(match => match[1]));
    return all.filter(other => other !== fn && (calls.has(other.name) || calls.has(`Self::${other.name}`) || calls.has(`self::${other.name}`)
        || (other.owner && calls.has(`${other.owner}::${other.name}`)) || (other.method && calls.has(`.${other.name}`)) || (!other.owner && passed.has(other.name))));
}

function withCallers(start, all, refused) {
    const reached = new Set(start);
    for (let grew = true; grew;) {
        grew = false;
        for (const fn of all) {
            if (reached.has(fn) || refused.test(fn.name)) continue;
            if (localCalls(fn, all).some(callee => reached.has(callee))) {
                reached.add(fn);
                grew = true;
            }
        }
    }
    return [...reached];
}

function pluginGap(repo, sources, names, home) {
    const inScope = sources.filter(source => home.includes(crateDir(source.file)));
    const holds = source => names.some(name => source.uses.has(name));
    if (inScope.some(source => holds(source) && !isConfigCode(source.file))) return null;
    const imports = importedIn(repo);
    for (const source of inScope.filter(holds)) {
        const all = functionsOf(repo, source.file);
        const readers = all.filter(fn => !CHECK_ONLY.test(fn.name) && names.some(name => fieldUses(fn.body).has(name)));
        for (const fn of withCallers(readers, all, CHECK_ONLY)) {
            if (inScope.some(other => other.file !== source.file && !isConfigCode(other.file) && callsMatch(other.calls, fn, source.file, other.file, imports))) return null;
            if (fn.name === 'from' && inScope.some(other => !isConfigCode(other.file) && other.calls.has('.into'))) return null;
        }
    }
    return inScope.some(holds)
        ? 'is read only by the config code itself, and nothing outside it calls what reads it'
        : 'is never read, only filled in';
}

function isPageCode(file) {
    return path.posix.dirname(file) === PAGE_DIR || file.startsWith(`${PAGE_HOST}/`);
}

function pageLiterals(repo) {
    return repo.memo('pageLiterals', () => {
        const found = [];
        for (const file of repo.list(PAGE_DIR).filter(entry => entry.endsWith('.rs') && isPageCode(entry))) {
            for (const fn of functionsOf(repo, file)) {
                for (const literal of braces(fn.body)) {
                    if (literal.isPattern) continue;
                    const fields = new Map();
                    for (const part of splitTop(literal.body)) {
                        const entry = /^\s*(?:r#)?([a-z_]\w*)\s*(?::(?!:)([\s\S]*))?$/.exec(part);
                        if (entry) fields.set(entry[1], localValue(fn.body, (entry[2] ?? entry[1]).trim()));
                    }
                    if (fields.size) found.push({ file, name: literal.name, fields });
                }
            }
        }
        return found;
    });
}

function localValue(body, expression) {
    if (!/^[a-z_]\w*$/.test(expression)) return expression;
    const bound = new RegExp(`\\blet\\s+(?:mut\\s+)?${expression}\\s*(?::[^=;]*)?=(?!=)([^;]*);`).exec(body);
    return bound ? bound[1].trim() : expression;
}

function definersOf(repo, files, segments, name) {
    const qualifiers = segments.filter(segment => !ROOTS.has(segment));
    const last = qualifiers[qualifiers.length - 1];
    const owner = last && /^[A-Z]/.test(last) ? last : null;
    const found = [];
    for (const { file, facts } of files) {
        if (!facts.use.defs.includes(name)) continue;
        if (!owner && !`/${modulePath(file).join('/')}`.endsWith(`/${qualifiers.join('/')}`)) continue;
        for (const fn of functionsOf(repo, file)) if (fn.name === name && fn.owner === owner) found.push({ file, fn });
    }
    return found;
}

function reachable(repo, start) {
    const all = functionsOf(repo, start.file);
    const found = new Set([start.fn]);
    for (const fn of found) for (const callee of localCalls(fn, all)) if (callee.params === 0) found.add(callee);
    return found;
}

function constantsOf(repo, file, functions) {
    const constants = new Set();
    const reads = new Set();
    for (const fn of functions) {
        for (const name of constantsPassed(fn.body)) constants.add(name);
        for (const name of fieldUses(fn.body)) reads.add(name);
    }
    for (const fn of functionsOf(repo, file)) {
        for (const literal of braces(fn.body)) {
            for (const part of splitTop(literal.body)) {
                const entry = /^\s*([a-z_]\w*)\s*:(?!:)([\s\S]*)$/.exec(part);
                if (entry && reads.has(entry[1])) for (const name of constantsPassed(entry[2])) constants.add(name);
            }
        }
    }
    return constants;
}

function accessorsFor(repo, files, expression) {
    const found = [];
    for (const match of matches(CALL, expression)) {
        const segments = segmentsOf(match[2]);
        if (!match[1] && segments.length) found.push(...definersOf(repo, files, segments, match[3]));
    }
    return found;
}

function trayGap(repo, files, stored, key) {
    const literals = pageLiterals(repo);
    const covers = literal => stored.filter(name => literal.fields.has(name)).length;
    const best = literals.reduce((kept, literal) => (covers(literal) > (kept ? covers(kept) : 0) ? literal : kept), null);
    if (!best || !best.fields.has(key)) return `no struct in ${PAGE_DIR} fills, so the page shows no stored value for it`;
    const accessors = accessorsFor(repo, files, best.fields.get(key));
    if (!accessors.length) return `${best.name} fills without calling a function that reads it, so nothing outside the settings page can share it`;
    const signature = list => list.map(entry => `${entry.file}\0${entry.fn.name}`).sort().join('\n');
    const others = [...best.fields].filter(([name]) => name !== key).map(([, expression]) => accessorsFor(repo, files, expression))
        .filter(list => signature(list) !== signature(accessors));
    const foreign = new Set(others.flatMap(list => list.flatMap(entry => [...reachable(repo, entry)])));
    const imports = importedIn(repo);
    for (const accessor of accessors) {
        const own = [...reachable(repo, accessor)].filter(fn => fn === accessor.fn || !foreign.has(fn));
        const readers = withCallers(own, functionsOf(repo, accessor.file), WRITER);
        const elsewhere = files.filter(({ file }) => file !== accessor.file && !isPageCode(file) && !file.startsWith(`${MIGRATIONS}/`));
        if (elsewhere.some(({ file, facts }) => readers.some(fn => callsMatch(new Set(facts.use.calls), fn, accessor.file, file, imports)))) return null;
        const shared = new Set(others.flat().filter(entry => entry.file === accessor.file).flatMap(entry => [...constantsOf(repo, entry.file, [...reachable(repo, entry)].filter(fn => !own.includes(fn)))]));
        const constants = [...constantsOf(repo, accessor.file, own)].filter(name => !shared.has(name));
        if (elsewhere.some(({ facts }) => constants.some(name => facts.use.passed.includes(name)))) return null;
    }
    const names = [...new Set(accessors.map(entry => `${moduleName(entry.file)}::${entry.fn.name}`))].join(', ');
    return `is read through ${names}, which only the settings page calls`;
}

module.exports = { PAGE_DIR, fileUse, keepsEveryUse, pluginGap, trayGap, isPageCode, isConfigCode, crateDir };
