'use strict';

const fs = require('node:fs');
const path = require('node:path');
const serde = require('./rust-serde.cjs');
const added = require('./rust-added.cjs');
const toml = require('./toml-lite.cjs');

const PUBLIC_FN = /\bpub(?:\s*\([^)]*\))?\s+(?:(?:const|async|unsafe|extern(?:\s+"[^"]*")?)\s+)*fn\s+([a-z_]\w*)/g;
const SKIPPED_DIRS = new Set(['target', 'node_modules']);
const VENDOR_DIRS = new Set(['vendor', 'third_party']);
const TEST_HELPER_FILE = /(?:^|[\\/])(?:testing|test_\w+)(?:\.rs$|[\\/])/;
const TEST_CFG = /^#\s*\[\s*cfg\s*\([\s\S]*(?<![\w"-])test(?![\w"-])/;
const USE_ITEM = /(?:\bpub(?:\s*\([^)]*\))?\s+)?\buse\s[^;]*;/g;
const INERT_ATTRIBUTE = /^#\s*\[\s*(?:allow|cfg|cfg_attr|cold|deprecated|doc|expect|inline|must_use|rustfmt::skip|target_feature|track_caller|warn)\b/;
const ANY_TYPE = '?';
const indexes = new Map();

function blank(text) {
    return text.replace(/[^\n]/g, ' ');
}

function repositoryRoot(filePath) {
    for (let dir = path.dirname(filePath); ; dir = path.dirname(dir)) {
        if (fs.existsSync(path.join(dir, '.git'))) return dir;
        if (path.dirname(dir) === dir) return null;
    }
}

function repositoryFiles(dir) {
    let entries;
    try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
        return [];
    }
    return entries.flatMap(entry => {
        if (entry.name.startsWith('.')) return [];
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
            if (SKIPPED_DIRS.has(entry.name) || fs.existsSync(path.join(full, '.git'))) return [];
            return repositoryFiles(full);
        }
        return entry.isFile() && (entry.name.endsWith('.rs') || entry.name === 'Cargo.toml') ? [full] : [];
    });
}

function readText(file) {
    try {
        return fs.readFileSync(file, 'utf8');
    } catch {
        return '';
    }
}

function production(file, text) {
    if (serde.isTestFile(file) || TEST_HELPER_FILE.test(added.repoPath(file))) return { code: '', clean: '', imports: [] };
    const { skeleton, clean } = serde.lexRust(text);
    const spans = serde.testSpans(skeleton);
    const kept = serde.blankSpans(skeleton, spans);
    return {
        code: kept.replace(USE_ITEM, blank),
        clean: serde.blankSpans(clean, spans),
        imports: kept.match(USE_ITEM) || [],
    };
}

function typeName(text) {
    const target = text.split(/\bwhere\b/)[0].trim().replace(/^(?:&\s*(?:'\w+\s+)?(?:mut\s+)?|dyn\s+)+/, '');
    const match = /^(?:\$?\w+\s*::\s*)*([A-Za-z_]\w*)\s*(?:<[\s\S]*)?$/.exec(target);
    return match ? match[1] : ANY_TYPE;
}

function implBlocks(code) {
    const blocks = [];
    for (const match of code.matchAll(/\bimpl\b/g)) {
        let previous = match.index - 1;
        while (previous >= 0 && /\s/.test(code[previous])) previous--;
        if (previous >= 0 && !/[;{}\]]/.test(code[previous]) && !/\bunsafe$/.test(code.slice(Math.max(0, previous - 6), previous + 1))) continue;
        const open = code.indexOf('{', match.index);
        if (open < 0) continue;
        let header = code.slice(match.index + 4, open).trim();
        if (header.startsWith('<')) header = header.slice(serde.matchForward(header, 0) + 1);
        const target = /\sfor\s(?!<)([\s\S]*)$/.exec(header);
        blocks.push({ start: open, end: serde.matchForward(code, open), type: typeName(target ? target[1] : header) });
    }
    return blocks;
}

function enclosingType(blocks, index) {
    const inside = blocks.filter(block => block.start < index && index < block.end);
    return inside.length > 0 ? inside[inside.length - 1].type : null;
}

function qualifierBefore(code, colons, blocks) {
    let end = colons;
    while (/\s/.test(code[end - 1] ?? '')) end--;
    if (code[end - 1] === '>') {
        let depth = 0;
        let at = end - 1;
        for (; at >= 0; at--) {
            if (code[at] === '>' && code[at - 1] !== '-' && code[at - 1] !== '=') depth++;
            else if (code[at] === '<' && --depth === 0) break;
        }
        const head = code.slice(0, Math.max(at, 0)).replace(/(?:::)?\s*$/, '');
        const generic = /(\$?\w+)$/.exec(head);
        if (!generic) return typeName(code.slice(at + 1, end - 1));
        return generic[1].startsWith('$') ? ANY_TYPE : generic[1];
    }
    const segment = /(\$?\w+)$/.exec(code.slice(Math.max(0, end - 80), end));
    if (!segment) return ANY_TYPE;
    if (segment[1] === 'Self') return enclosingType(blocks, colons) ?? ANY_TYPE;
    if (segment[1] === '$crate') return 'crate';
    return segment[1].startsWith('$') ? ANY_TYPE : segment[1];
}

function blankInertAttributes(code) {
    return code.replace(/#\s*\[[^\]\n]*\]/g, attribute => INERT_ATTRIBUTE.test(attribute) ? blank(attribute) : attribute);
}

function attributeStrings(clean) {
    const names = new Set();
    for (const match of clean.matchAll(/#!?\s*\[/g)) {
        const attribute = clean.slice(match.index, serde.matchForward(clean, match.index + match[0].length - 1) + 1);
        for (const literal of attribute.matchAll(/"([\w:]+)"/g)) names.add(literal[1].split('::').pop());
    }
    return names;
}

function readFacts(file, text) {
    const { code, clean, imports } = production(file, text);
    const facts = {
        methods: new Set(),
        paths: new Set(),
        bare: new Set(),
        attributes: attributeStrings(clean),
        imported: new Set(),
        renamed: [],
        globs: /\bmacro_rules!/.test(code),
    };
    if (!code) return facts;
    const blocks = implBlocks(code);
    for (const match of blankInertAttributes(code).matchAll(/(?<![\w$'])([a-z_]\w*)\b/g)) {
        const name = match[1];
        const before = code.slice(Math.max(0, match.index - 12), match.index).trimEnd();
        const after = /^\s*(::\s*<|::|:|!(?!=)|\()?/.exec(code.slice(match.index + name.length, match.index + name.length + 40))[1] ?? '';
        if (after === '::' || after === '!' || /\bfn$/.test(before)) continue;
        if (before.endsWith('::')) {
            const colons = code.lastIndexOf('::', match.index - 1);
            facts.paths.add(`${qualifierBefore(code, colons, blocks)}::${name}`);
        } else if (/(?<!\.)\.$/.test(before)) {
            if (after === '(' || after.startsWith('::')) facts.methods.add(name);
        } else if (after !== ':') {
            facts.bare.add(name);
        }
    }
    for (const item of imports) {
        if (/\*/.test(item)) facts.globs = true;
        for (const name of item.matchAll(/\b[A-Za-z_]\w*\b/g)) facts.imported.add(name[0]);
        for (const alias of item.matchAll(/\b(\w+)\s+as\s+(\w+)/g)) facts.renamed.push([alias[1], alias[2]]);
    }
    for (const alias of code.matchAll(/\btype\s+(\w+)\s*(?:<[^=;]*>)?\s*(?::[^=;]*)?=\s*([^;]+);/g)) {
        facts.renamed.push([typeName(alias[2]), alias[1]]);
    }
    return facts;
}

function calledNames(facts) {
    const free = [...facts.attributes, ...facts.renamed.map(([from]) => from)];
    for (const name of facts.bare) if (facts.globs || facts.imported.has(name)) free.push(name);
    const associated = [...facts.attributes].map(name => `${ANY_TYPE}::${name}`);
    for (const entry of facts.paths) {
        associated.push(entry, `*::${entry.slice(entry.indexOf('::') + 2)}`);
        if (!/^[A-Z]/.test(entry)) free.push(entry.slice(entry.indexOf('::') + 2));
    }
    return [
        ...free.map(name => `free ${name}`),
        ...associated.map(name => `type ${name}`),
        ...[...facts.methods].map(name => `method ${name}`),
    ];
}

function crateOf(manifest) {
    let value;
    try {
        value = toml.parse(readText(manifest)).value;
    } catch {
        return null;
    }
    if (typeof value.package?.name !== 'string') return null;
    const tables = [value, ...Object.values(value.target ?? {})];
    const names = kinds => tables.flatMap(table => kinds.flatMap(kind => Object.entries(table[kind] ?? {})))
        .map(([key, spec]) => spec?.package ?? key);
    return {
        dir: path.dirname(manifest),
        name: value.package.name,
        ships: names(['dependencies', 'build-dependencies']),
        tests: names(['dev-dependencies']),
    };
}

function testCrates(crates) {
    const found = new Set();
    for (let size = -1; size !== found.size;) {
        size = found.size;
        for (const { name } of crates) {
            const shipped = crates.some(user => !found.has(user.name) && user.ships.includes(name));
            const tested = crates.some(user => user.tests.includes(name) || user.ships.includes(name));
            if (tested && !shipped) found.add(name);
        }
    }
    return crates.filter(entry => found.has(entry.name)).map(entry => entry.dir);
}

function isInside(file, dir) {
    return file.startsWith(dir + path.sep);
}

function isVendored(root, file) {
    return VENDOR_DIRS.has(path.relative(root, file).split(path.sep)[0]);
}

function repositoryIndex(root) {
    if (indexes.has(root)) return indexes.get(root);
    const files = repositoryFiles(root);
    const crates = files.filter(file => path.basename(file) === 'Cargo.toml').map(crateOf).filter(Boolean);
    const owned = crates.filter(entry => !isVendored(root, entry.dir));
    const names = new Set(owned.map(entry => entry.name));
    const vendorUsers = crates.filter(entry => isVendored(root, entry.dir) && entry.ships.some(name => names.has(name)));
    const testOnly = testCrates([...owned, ...vendorUsers]);
    const callers = new Map();
    const renamed = [];
    for (const file of files) {
        if (!file.endsWith('.rs') || testOnly.some(dir => isInside(file, dir))) continue;
        if (isVendored(root, file) && !vendorUsers.some(entry => isInside(file, entry.dir))) continue;
        const facts = readFacts(file, readText(file));
        for (const key of calledNames(facts)) {
            if (!callers.has(key)) callers.set(key, []);
            if (!callers.get(key).includes(file)) callers.get(key).push(file);
        }
        renamed.push(...facts.renamed);
    }
    const index = { callers, renamed, testOnly };
    indexes.set(root, index);
    return index;
}

function typeNames(type, renamed) {
    const names = new Set([type, ANY_TYPE]);
    for (let size = 0; size !== names.size;) {
        size = names.size;
        for (const [from, to] of renamed) if (from !== ANY_TYPE && names.has(from)) names.add(to);
    }
    return [...names];
}

function callKeys(fn, renamed) {
    if (fn.type === null) return [`free ${fn.name}`];
    const keys = fn.type === ANY_TYPE ? [`type *::${fn.name}`] : typeNames(fn.type, renamed).map(type => `type ${type}::${fn.name}`);
    return fn.method ? [...keys, `method ${fn.name}`] : keys;
}

function publicFns(file, content) {
    const { code, clean } = production(file, content);
    const blocks = implBlocks(code);
    return [...code.matchAll(PUBLIC_FN)].flatMap(match => {
        const attributes = serde.precedingAttributes(code, clean, match.index);
        if (attributes.some(attribute => !INERT_ATTRIBUTE.test(attribute) || TEST_CFG.test(attribute))) return [];
        let at = match.index + match[0].length;
        while (/\s/.test(code[at] ?? '')) at++;
        if (code[at] === '<') at = serde.matchForward(code, at) + 1;
        const open = code.indexOf('(', at);
        const receiver = /^\(\s*(?:&\s*(?:'\w+\s+)?)?(?:mut\s+)?self\b/.test(code.slice(open, open + 60));
        const type = enclosingType(blocks, match.index);
        return [{ name: match[1], type, method: type !== null && receiver, index: match.index, line: added.lineAt(code, match.index) }];
    });
}

function scan(file, content) {
    const fns = publicFns(file, content);
    if (fns.length === 0) return [];
    const root = repositoryRoot(file);
    if (!root) return [];
    const { callers, renamed, testOnly } = repositoryIndex(root);
    if (testOnly.some(dir => isInside(file, dir))) return [];
    const own = readFacts(file, content);
    const ownCalls = new Set([...calledNames(own), ...[...own.bare].map(name => `free ${name}`)]);
    const called = key => ownCalls.has(key) || (callers.get(key) || []).some(caller => caller !== file);
    return fns.filter(fn => !callKeys(fn, [...own.renamed, ...renamed]).some(called)).map(fn => {
        const name = fn.type ? `${fn.type}::${fn.name}` : fn.name;
        return { key: `uncalled:${name}`, line: fn.line, text: `pub fn ${name} has no caller in production code; only tests call it, or nothing does` };
    });
}

function newViolations(file, baseline, content) {
    return added.addedViolations(file, baseline, content, scan);
}

module.exports = { newViolations, formatViolations: added.formatViolations };
