#!/usr/bin/env node
'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const lintMode = require('./hook-lint-mode.cjs');
const { inQolRepo } = require('./qol-repo.cjs');
const toml = require('./toml-lite.cjs');
const rust = require('./rust-serde.cjs');
const { namesWhatIsMissing } = require('./empty-list.cjs');
const settingUse = require('./setting-use.cjs');
const { sentenceCase } = require('./name-case.cjs');
const worksHere = require('./works-here.cjs');
const told = require('./told.cjs');

const INSPECTED_TOOLS = new Set(['Edit', 'Write', 'MultiEdit']);
const CONTRACT_TYPES = {
    'plugin.toml': 'PluginManifest',
    'qol-config.toml': 'ConfigSpecV1',
    'qol-runtime.toml': 'RuntimeSpec',
};
const SCHEMA_DIRS = ['libs/plugin-api/src', 'libs/config/src', 'libs/conventions/src', 'libs/platform/src'];
const MARK_DIR = 'libs/theme/src';
const READER_DIRS = ['apps', 'libs'];
const LISTED = ['apps', 'libs', 'plugins', 'Cargo.toml'];
const ROOT_MARKER = path.join('libs', 'plugin-api', 'Cargo.toml');
const EXECUTABLE_KINDS = new Set(['run', 'settings']);
const DOCTOR_WIRING = /\.\s*doctor_(?:check|checks|provider|aggregate_provider)\s*\(/;
const UNSTORED_FALLBACK = { unstored: ['action', 'list', 'status', 'qr_code', 'gamepad', 'display_layout'], exceptions: [{ kind: 'number', field: 'active_query' }] };
const SEPARATORS = new Set(['_', '-', ' ', ':', '.', '/']);
const CONTRACT_PATH = /^(plugins\/[^/]+)\/(?:plugin|qol-config|qol-runtime)\.toml$/;
const SOURCE_PATH = /^(plugins\/[^/]+)\/(?:src\/.+\.rs|Cargo\.toml)$/;
const TRAY_CONTRACT_PATH = /^apps\/tray\/src\/.+-config\.toml$/;
const TRAY_READER_PATH = /^(?:apps|libs)\/.+\.rs$/;
const CANDIDATE_PATH = /[\\/]plugins[\\/][^\\/]+[\\/](?:plugin\.toml|qol-config\.toml|qol-runtime\.toml|Cargo\.toml|src[\\/].+\.rs)$|[\\/](?:apps|libs)[\\/][^\\/]+[\\/]src[\\/].+(?:\.rs|-config\.toml)$/;
const SKILL = 'qol-tray:qol-tray-core, "Contracts are honoured to the letter"';
const PLATFORM_OS = new Set(['linux', 'macos', 'windows']);
const BOOLEAN_STATES = new Set(['true', 'false']);
const SLIDER_VARIANT = 'slider';
const RETIRED_SLIDERS = new Set(['wide_slider', 'level_slider']);
const TEXT_KEY = /^(?:label|title|description|placeholder|subtitle|detail|hint|tooltip|message|summary|note|button|name)$|_(?:label|labels|title|description|subtitle|detail|hint|tooltip|message|text|note)$/;
const RESTART_VERB = '(?:restart|relaunch|reopen|re-open|reload|reboot|quit and reopen|log out and back in)';
const TAKES_EFFECT = '\\b(?:appl(?:y|ies|ied)|take effect|takes effect|go into effect|goes into effect|picks? (?:it|them|this|that|the changes?) up)\\b';
const APPLY_STEP = [
    new RegExp(`(?:^|[.!?:;]\\s+|\\b(?:please|then|first|and|or|you must|you need to|you should|you have to|must|need to)\\s+)${RESTART_VERB}\\b[^.!?]*${TAKES_EFFECT}`, 'i'),
    /\b(?:needs?|requires?)\s+(?:a|an|the)?\s*(?:app\s+|plugin\s+|full\s+)?(?:restart|relaunch|reboot)\b/i,
    /\b(?:restart|relaunch|reboot)\s+(?:is\s+)?(?:needed|required)\b/i,
    /\b(?:after|until)\s+(?:a\s+|the\s+|you\s+|next\s+)*(?:restart|relaunch|reboot)\b/i,
    /\b(?:takes?\s+effect|applies|applied)\s+(?:only\s+)?(?:after|on|at|upon|following|next)\b[^.!?]*\b(?:restart|relaunch|reload|reboot|launch)/i,
    /\b(?:press|click|tap|hit|choose|select)\s+(?:the\s+)?["'“]?apply\b/i,
    /\b(?:until|unless|once|before|after)\s+you\s+apply\b/i,
    /\bapply\s+button\b/i,
];
const KEYMAP = 'plugins/keyremap';
const NAME_PARTS = ['verb', 'thing'];
const VERB_LISTS = 'libs/plugin-api/src/manifest/action_name.rs';
const MAX_LISTED = 12;
const CACHE_SLACK = 4;

const RULES = {
    parse: ['Contract does not parse', 'fix the TOML syntax'],
    schema: ['Contract struct is missing', 'teach the lint the struct that now parses this file'],
    unknown: ['Key is not part of the contract', 'fix the key against the Rust struct named here, or add the field to that struct and make the code use it'],
    type: ['Value has the wrong type', 'give the value the type the Rust struct declares'],
    missing: ['Required key is missing', 'add the key the Rust struct requires'],
    variant: ['Value is not an allowed name', 'use a name the Rust enum accepts'],
    unread: ['Key is accepted but nothing reads it', 'make the code read the field, or delete it from the struct and from every TOML'],
    target: ['Action has no execution target', 'give the plugin an enabled [daemon] socket or a [runtime] command, or delete the action'],
    dispatch: ['Action is never dispatched', 'handle this token in the plugin before declaring the action, or delete the action'],
    shortcut: ['Shortcut runs no declared action', 'point the shortcut at a run or settings [action.*] id'],
    launcherExport: ['Launcher entry is written by hand', 'delete the [[shortcuts]] entry: qol lists every action a key can run in the launcher too, from its [action.*] entry. Only "open" keeps one, because it is the app itself'],
    duplicate: ['Shortcut id is declared twice', 'give every [[shortcuts]] entry its own id'],
    binary: ['Command is not built by this plugin', "name a binary the plugin's Cargo.toml builds"],
    icon: ['Icon names no mark', 'use a qol_theme::Mark name from libs/theme, or draw the mark there'],
    doctor: ['Doctor capability does not match the code', 'register doctor checks on the HeadlessApp, or set [capabilities] doctor to match the code'],
    menu: ['Menu items are ignored', 'delete the entry, or declare it as an [action.*] table the tray runs'],
    sectionAction: ['Section lists an undeclared action', 'list run or settings [action.*] ids from plugin.toml'],
    toggle: ['Toggle action names no stored setting', 'point config_key at a stored qol-config.toml field'],
    scope: ['Config scope names no stored setting', 'scope a stored qol-config.toml key or one of its parent paths'],
    binding: ['Setting is never read by the plugin', "read the key through a field of the plugin's Deserialize config struct before declaring it, or delete the setting"],
    settingUse: ['Setting does nothing outside its settings page', 'make the code that acts on the setting read it, or delete the setting'],
    subHeader: ['Settings header has no sub header', 'give the section, or the contract root when fields sit outside every section, a non-empty description'],
    redundantHeader: ['Settings header repeats its only row', 'give the section a label that differs from its only field label, or add a second field'],
    statusValue: ['Status value is never emitted', 'emit the state from the plugin or delete it from the map'],
    statusQuiet: ['Status row shows while all is well', 'list the normal states in hide_values, so the row shows only while something needs the user'],
    emptyList: ['Empty list does not name what is missing', 'write "No" plus what is missing, such as "No presets saved", with no "yet" and no full stop; how to fill the list is a second sentence: "No lights paired. Find lights to pair one."'],
    numberSlider: ['Bounded number is not a slider', 'add variant = "slider", so the number drags, types and steps like every other bounded number in settings'],
    retiredSlider: ['Slider variant is retired', 'use variant = "slider", the one slider; a live level is a flavor of it, given by level_query and level_value_from on the same field'],
    pageList: ['Settings page mixes a list with other fields', 'give the inline list a page of its own, opened by one type = "page" field (qol-project:qol-gpui-theme, "One list per page")'],
    platformScope: ['Setting is read on one OS only', 'add platforms = [...] naming the OSes whose code reads it, or read it on the others'],
    nameCase: ['Name is not in sentence case', 'capitalise the first word and proper names only: "Turn main light on", "Pair Bluetooth device"'],
    nameParts: ['Action name is not built from its parts', 'give the action verb and thing, and qol builds its name from them the same way everywhere: verb = "clear", thing = "clipboard history" reads "Clear clipboard history". The two sides of a switch and settings actions give neither, because their names come from the switch and from qol'],
    heldKey: ['Action and its verb disagree on what a held key does', 'match the keys to the verb: a step up or down, listed in STEPS of libs/plugin-api/src/manifest/action_name.rs, takes continuous = true, so a held key keeps stepping; a verb in GLIDES takes while_held = true as well; every other verb takes neither'],
    loneAction: ['Hotkey list offers an action a key cannot run', 'add hotkey = false to the action: a key press carries no input, so only a page or a program that sends the input can run it'],
    switchKey: ['Switch cannot be put on a key as Toggle, On and Off', 'declare one action with verb = "toggle", its thing and switch = { on = "<action>", off = "<action>" }, and add query and value from the settings switch: the tray then reads the state and runs the other side'],
    switchState: ['Switch does not say whether it is on or off', 'add query and value to the switch, naming a [query.*] of qol-runtime.toml and the boolean in its answer, and drop args: qol then runs the other side itself and shows the new state'],
    switchEcho: ['Plugin shows a switch state that qol shows', 'delete the message: qol shows the new state after every press. A change no key made says what made it, such as "Night mode started on schedule"'],
    unanswered: ['Action ends without saying what came of it', 'nobody sees the result of this action, so qol shows a card, and it may only say what is true: queue the command with ReadResult::ask(|answer| Command::...(answer)) and end it with answer.end(..) once the work is done or has failed. Only if the result shows by itself, say so with result = { seen = "on-screen", why = "..." } on the action'],
    toldTwice: ['Plugin shows a card that qol shows too', 'return the text instead, with ReadResult::Told(Told::says(..)) or answer.tell(..): qol then shows it once, and only when a key or the launcher ran the action'],
    ownPicture: ['Choice has no picture of its own', 'give it a picture that nothing else on the same card has, never letters: pick a name from libs/config/src/contract/pictures.rs, or draw a new one in libs/gpui/src/pictures/actions.rs'],
    lookupPicture: ['Looked-up choices have no picture', 'add lookup_picture = "<picture>" to the field, the picture for every found choice that brings none of its own; the panel numbers choices that would look the same'],
    applyStep: ['Setting text asks for a restart or an apply', 'delete the sentence and make the setting take effect when it is chosen: every qol setting does, so no text may tell the user to restart something or press apply'],
    elsewhere: ['Action is offered on a system that cannot do it', 'give the action, and whatever leads to it, platforms = [...] with only the systems that can do it: qol then lists it nowhere else'],
    rawRefusal: ['System refuses without saying which actions it takes away', 'say it through qol_runtime::NotHere, a const that names the actions of plugin.toml that lead here, and narrow their platforms. A capability that only some systems have is a default of the trait instead'],
    unhandled: ['Runtime entry is never handled', "handle the id in the plugin's dispatch before declaring it, or delete it from qol-runtime.toml"],
};

function isTable(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function relative(root, file) {
    return path.relative(root, file).split(path.sep).join('/');
}

function sha1(text) {
    return crypto.createHash('sha1').update(text).digest('hex');
}

function parseToml(text) {
    if (text === null) return null;
    try {
        return toml.parse(text).value;
    } catch {
        return null;
    }
}

function git(root, args) {
    const result = spawnSync('git', ['-C', root, '--no-optional-locks', ...args], {
        encoding: 'utf8',
        maxBuffer: 256 * 1024 * 1024,
    });
    return result.status === 0 ? result.stdout.split('\0').filter(Boolean) : [];
}

function listing(root) {
    const shas = new Map();
    for (const line of git(root, ['ls-files', '-z', '-s', '--', ...LISTED])) {
        const tab = line.indexOf('\t');
        const [, sha, stage] = line.slice(0, tab).split(' ');
        shas.set(line.slice(tab + 1), stage === '0' ? sha : null);
    }
    const status = git(root, ['status', '--porcelain=v1', '-z', '--untracked-files=all', '--', ...LISTED]);
    for (let index = 0; index < status.length; index++) {
        const code = status[index].slice(0, 2);
        const file = status[index].slice(3);
        if (/[RC]/.test(code[0])) index++;
        if (code.includes('D')) shas.delete(file);
        else shas.set(file, null);
    }
    return { shas, files: [...shas.keys()].sort() };
}

function lintVersion() {
    const hash = crypto.createHash('sha1');
    for (const file of [__filename, require.resolve('./rust-serde.cjs'), require.resolve('./setting-use.cjs'), require.resolve('./told.cjs')]) hash.update(fs.readFileSync(file));
    return hash.digest('hex');
}

const cache = { file: null, version: null, entries: null, added: 0, fresh: new Set() };

function cacheEntries() {
    if (cache.entries) return cache.entries;
    cache.file = path.join(os.tmpdir(), 'qol-plugin-contract', 'facts.json');
    cache.version = lintVersion();
    cache.entries = new Map();
    try {
        const stored = JSON.parse(fs.readFileSync(cache.file, 'utf8'));
        if (stored.version === cache.version) cache.entries = new Map(Object.entries(stored.entries));
    } catch {}
    return cache.entries;
}

function saveCache(repo) {
    if (!cache.added) return;
    let entries = cache.entries;
    const tree = repo.tree();
    if (entries.size > CACHE_SLACK * tree.files.length) {
        const live = new Set(tree.files.map(file => `${file}\0${tree.shas.get(file)}`));
        entries = new Map([...entries].filter(([key]) => live.has(key) || cache.fresh.has(key)));
    }
    const temporary = `${cache.file}.${process.pid}.tmp`;
    try {
        fs.mkdirSync(path.dirname(cache.file), { recursive: true });
        fs.writeFileSync(temporary, JSON.stringify({ version: cache.version, entries: Object.fromEntries(entries) }));
        fs.renameSync(temporary, cache.file);
        cache.added = 0;
    } catch {
        try {
            fs.unlinkSync(temporary);
        } catch {}
    }
}

function functionBodies(skeleton, name) {
    const bodies = [];
    for (const match of skeleton.matchAll(new RegExp(`\\bfn\\s+${name}\\s*\\(`, 'g'))) {
        const open = skeleton.indexOf('{', match.index);
        if (open >= 0) bodies.push([open, rust.matchForward(skeleton, open)]);
    }
    return bodies;
}

function storageRules(skeleton) {
    let kinds = null;
    let negated = false;
    const exceptions = [];
    for (const [start, end] of functionBodies(skeleton, 'has_stored_value')) {
        const body = skeleton.slice(start, end);
        const named = [...body.matchAll(/\bSelf::(\w+)/g)].map(match => match[1]);
        if (named.length && !kinds) {
            kinds = named;
            negated = /!\s*matches!\s*\(/.test(body);
        }
        for (const match of body.matchAll(/\b\w+::(\w+)\s*&&\s*self\.(\w+)\.is_some\(\)/g)) exceptions.push({ kind: match[1], field: match[2] });
    }
    return kinds ? { kinds, negated, exceptions } : null;
}

function fileFacts(rel, content) {
    const lexed = rust.production(rel, content);
    if (!lexed) return null;
    const facts = {
        strings: [...new Set(lexed.strings.map(string => string.value))],
        reads: [...rust.fieldReads([{ file: rel, lexed }])],
        items: rust.fileItems(rel, lexed),
        doctor: DOCTOR_WIRING.test(lexed.skeleton),
        use: settingUse.fileUse(lexed.skeleton),
    };
    if (/\bfn\s+from_name\b/.test(lexed.skeleton)) {
        const [body] = functionBodies(lexed.skeleton, 'name');
        if (body) facts.marks = lexed.strings.filter(string => string.start > body[0] && string.start < body[1]).map(string => string.value);
    }
    const storage = storageRules(lexed.skeleton);
    if (storage) facts.storage = storage;
    return facts;
}

function diskFacts(repo, rel) {
    const sha = repo.tree().shas.get(rel);
    let content;
    let key;
    if (sha) {
        key = `${rel}\0${sha}`;
    } else {
        content = repo.read(rel);
        if (content === null) return null;
        key = `${rel}\0c${sha1(content)}`;
    }
    const entries = cacheEntries();
    cache.fresh.add(key);
    if (entries.has(key)) return entries.get(key);
    if (content === undefined) content = repo.read(rel);
    const facts = content === null ? null : fileFacts(rel, content);
    entries.set(key, facts);
    cache.added++;
    return facts;
}

function invalidates(file, key) {
    if (key === 'reads' || key === 'tray' || key === 'pageLiterals') return /^(?:apps|libs)\//.test(file);
    const own = /^(?:source|functions):(.+)$/.exec(key);
    if (own) return file === own[1];
    if (key === 'schema' || key === 'storage') return SCHEMA_DIRS.some(dir => file.startsWith(`${dir}/`));
    if (key === 'marks') return file.startsWith(`${MARK_DIR}/`);
    if (key === 'pluginNames') return /^plugins\/[^/]+\/plugin\.toml$/.test(file);
    if (key === 'workspace') return file === 'Cargo.toml';
    if (key.startsWith('verbs:')) return file === VERB_LISTS;
    if (key.startsWith('plugin:')) return file.startsWith(`${key.slice(7).split('\0')[0]}/`) || file.startsWith('libs/') || file === 'Cargo.toml';
    return true;
}

function createRepo(root, overrides = new Map(), base = null) {
    const contents = new Map();
    const listings = new Map();
    const memos = new Map();
    const facts = new Map();
    const overridden = [...overrides.keys()].map(file => relative(root, file));
    let tree = null;
    const repo = {
        root,
        tree() {
            if (base) return base.tree();
            if (!tree) tree = listing(root);
            return tree;
        },
        read(rel) {
            const absolute = path.join(root, rel);
            if (overrides.has(absolute)) return overrides.get(absolute);
            if (base) return base.read(rel);
            if (!contents.has(rel)) {
                let text = null;
                try {
                    text = fs.readFileSync(absolute, 'utf8');
                } catch {}
                contents.set(rel, text);
            }
            return contents.get(rel);
        },
        list(dir) {
            if (base) {
                const listed = base.list(dir);
                const extra = overridden.filter(file => file.startsWith(`${dir}/`) && !listed.includes(file));
                return extra.length ? [...listed, ...extra] : listed;
            }
            if (!listings.has(dir)) listings.set(dir, repo.tree().files.filter(file => file.startsWith(`${dir}/`)));
            return listings.get(dir);
        },
        facts(rel) {
            const absolute = path.join(root, rel);
            if (overrides.has(absolute)) {
                if (!facts.has(rel)) facts.set(rel, fileFacts(rel, overrides.get(absolute)));
                return facts.get(rel);
            }
            if (base) return base.facts(rel);
            if (!facts.has(rel)) facts.set(rel, diskFacts(repo, rel));
            return facts.get(rel);
        },
        memo(key, compute) {
            if (base && !overridden.some(file => invalidates(file, key))) return base.memo(key, compute);
            if (!memos.has(key)) memos.set(key, compute());
            return memos.get(key);
        },
    };
    return repo;
}

const baseRepos = new Map();

function repoFor(root, overrides = new Map()) {
    if (!baseRepos.has(root)) baseRepos.set(root, createRepo(root));
    const base = baseRepos.get(root);
    return overrides.size ? createRepo(root, overrides, base) : base;
}

function rustFiles(repo, dir) {
    return repo.list(dir).filter(file => file.endsWith('.rs') && !rust.isTestFile(path.join(repo.root, file)));
}

function factsIn(repo, files) {
    return files.map(file => repo.facts(file)).filter(Boolean);
}

function taggedFacts(repo, files) {
    return files.map(file => ({ file, facts: repo.facts(file) })).filter(entry => entry.facts);
}

function contractSchema(repo) {
    return repo.memo('schema', () => rust.schemaOf(factsIn(repo, SCHEMA_DIRS.flatMap(dir => rustFiles(repo, dir))).map(facts => facts.items)));
}

function readers(repo) {
    return repo.memo('reads', () => {
        const fields = new Set();
        const strings = new Set();
        for (const facts of factsIn(repo, READER_DIRS.flatMap(dir => rustFiles(repo, dir)))) {
            for (const name of facts.reads) fields.add(name);
            for (const value of facts.strings) strings.add(value);
        }
        return { fields, strings };
    });
}

function markNames(repo) {
    return repo.memo('marks', () => {
        const owner = factsIn(repo, rustFiles(repo, MARK_DIR)).find(facts => facts.marks);
        return owner ? new Set(owner.marks) : null;
    });
}

function storage(repo) {
    return repo.memo('storage', () => {
        const kind = rust.lookup(contractSchema(repo), 'FieldKind');
        const rules = kind?.kind === 'enum' ? repo.facts(kind.file)?.storage : null;
        if (!rules) return { unstored: new Set(UNSTORED_FALLBACK.unstored), exceptions: UNSTORED_FALLBACK.exceptions };
        const wire = name => {
            const variant = kind.variants.find(entry => entry.rust === name);
            return variant ? rust.variantWire(variant, kind.renameAll) : name;
        };
        const listed = new Set(rules.kinds);
        return {
            unstored: new Set(kind.variants.filter(variant => rules.negated === listed.has(variant.rust)).map(variant => rust.variantWire(variant, kind.renameAll))),
            exceptions: rules.exceptions.map(exception => ({ kind: wire(exception.kind), field: exception.field })),
        };
    });
}

function isStored(repo, field) {
    if (!isTable(field) || typeof field.type !== 'string') return false;
    const { unstored, exceptions } = storage(repo);
    if (unstored.has(field.type)) return false;
    return !exceptions.some(exception => exception.kind === field.type && field[exception.field] !== undefined);
}

function pathDependencies(repo, dir, cargo) {
    const workspace = repo.memo('workspace', () => parseToml(repo.read('Cargo.toml')) ?? {});
    const shared = isTable(workspace.workspace?.dependencies) ? workspace.workspace.dependencies : {};
    const tables = [cargo.dependencies, ...Object.values(isTable(cargo.target) ? cargo.target : {}).map(target => target?.dependencies)];
    const found = new Set();
    for (const table of tables) {
        if (!isTable(table)) continue;
        for (const [name, spec] of Object.entries(table)) {
            if (!isTable(spec)) continue;
            if (typeof spec.path === 'string') found.add(path.posix.normalize(path.posix.join(dir, spec.path)));
            else if (spec.workspace === true && typeof shared[name]?.path === 'string') found.add(path.posix.normalize(shared[name].path));
        }
    }
    return [...found];
}

function binaries(dir, cargo, files) {
    const bins = new Set((Array.isArray(cargo.bin) ? cargo.bin : []).map(bin => bin?.name).filter(name => typeof name === 'string'));
    const name = cargo.package?.name;
    if (typeof name === 'string' && files.includes(`${dir}/src/main.rs`)) bins.add(name);
    if (cargo.package?.autobins !== false) {
        for (const file of files) {
            const match = /^src\/bin\/([^/]+?)(?:\.rs|\/main\.rs)$/.exec(file.slice(dir.length + 1));
            if (match) bins.add(match[1]);
        }
    }
    return bins;
}

function pluginFacts(repo, dir) {
    return repo.memo(`plugin:${dir}`, () => {
        const cargo = parseToml(repo.read(`${dir}/Cargo.toml`)) ?? {};
        const ownTagged = taggedFacts(repo, rustFiles(repo, `${dir}/src`));
        const depTagged = taggedFacts(repo, pathDependencies(repo, dir, cargo).flatMap(dep => rustFiles(repo, `${dep}/src`)));
        const own = ownTagged.map(entry => entry.facts);
        const all = [...own, ...depTagged.map(entry => entry.facts)];
        const strings = new Set();
        const reads = new Set();
        for (const facts of all) {
            for (const value of facts.strings) strings.add(value);
            for (const name of facts.reads) reads.add(name);
        }
        return {
            bins: binaries(dir, cargo, repo.list(`${dir}/src`)),
            strings,
            ownStrings: new Set(own.flatMap(facts => facts.strings)),
            ownWires: new Set(own.flatMap(facts => facts.items.defs).filter(def => def.kind === 'enum' && def.serialize).flatMap(def => def.variants.map(variant => rust.variantWire(variant, def.renameAll)))),
            hasOwnSource: own.length > 0,
            sources: [...ownTagged, ...depTagged].map(entry => ({ file: entry.file, reads: new Set(entry.facts.reads), strings: new Set(entry.facts.strings), uses: new Set(entry.facts.use.uses), calls: new Set(entry.facts.use.calls) })),
            reads,
            schema: rust.schemaOf(all.map(facts => facts.items)),
            doctorWired: own.some(facts => facts.doctor),
        };
    });
}

function mentions(strings, token) {
    if (strings.has(token)) return true;
    for (let at = 1; at < token.length; at++) {
        if (!strings.has(token.slice(0, at))) continue;
        if (strings.has(token.slice(at))) return true;
        if (SEPARATORS.has(token[at]) && strings.has(token.slice(at + 1))) return true;
    }
    return false;
}

function finding(file, line, rule, subject, detail) {
    return { file, line: line || 1, rule, subject, detail };
}

function stableSubject(tomlPath) {
    return tomlPath.replace(/\[\d+\]/g, '[]');
}

function schemaFindings(repo, doc, typeName) {
    const result = rust.checkDocument(contractSchema(repo), typeName, doc.value);
    if (!result) {
        return [finding(doc.file, 1, 'schema', typeName, `no Deserialize struct named ${typeName} exists under ${SCHEMA_DIRS.join(', ')}, so nothing checks this file`)];
    }
    const out = [];
    const fatal = 'so the tray refuses the whole file';
    const at = problem => (problem.table ? toml.keyLine(doc.lines, problem.table, problem.key) : 1);
    for (const problem of result.problems) {
        if (problem.kind === 'unknown') {
            out.push(finding(doc.file, at(problem), 'unknown', stableSubject(problem.path), `${problem.path} is not a field of ${problem.owner.name}, ${problem.strict ? fatal : 'so serde drops it and it does nothing'}`));
        } else if (problem.kind === 'type') {
            out.push(finding(doc.file, at(problem), 'type', stableSubject(problem.path || ''), `${problem.path || 'the file'} must be ${problem.expected}, not ${problem.actual}, ${fatal}`));
        } else if (problem.kind === 'missing') {
            const where = problem.path ? `${problem.path}.${problem.missing}` : problem.missing;
            out.push(finding(doc.file, at(problem), 'missing', stableSubject(where), `${where} is required by ${problem.owner.name}, ${fatal}`));
        } else if (problem.kind === 'variant') {
            out.push(finding(doc.file, at(problem), 'variant', stableSubject(problem.path), `${problem.path} = ${JSON.stringify(problem.actual)} is not one of ${problem.allowed.join(', ')}, ${fatal}`));
        }
    }
    const { fields, strings } = readers(repo);
    for (const use of result.used) {
        const line = toml.keyLine(doc.lines, use.table, use.key);
        if (use.swallowed) {
            if (!(fields.has(use.field.rust) && strings.has(use.key))) {
                out.push(finding(doc.file, line, 'unknown', stableSubject(use.path), `${use.path} is not a field of ${use.owner.name}; it lands in ${use.owner.name}.${use.field.rust}, and no code looks up "${use.key}" there`));
            }
        } else if (!fields.has(use.field.rust)) {
            out.push(finding(doc.file, line, 'unread', stableSubject(use.path), `${use.path} sets ${use.owner.name}.${use.field.rust}, which no code outside tests reads`));
        }
    }
    return out;
}

function executableIds(manifest) {
    const actions = isTable(manifest.action) ? manifest.action : {};
    const ids = new Set();
    if (Object.keys(actions).length) {
        for (const [id, action] of Object.entries(actions)) {
            if (isTable(action) && EXECUTABLE_KINDS.has(action.kind ?? 'run')) ids.add(id);
        }
        return ids;
    }
    const walk = items => {
        for (const item of Array.isArray(items) ? items : []) {
            if (!isTable(item)) continue;
            if (item.type === 'action' && typeof item.id === 'string') ids.add(item.id);
            if (item.type === 'submenu') walk(item.items);
        }
    };
    walk(isTable(manifest.menu) ? manifest.menu.items : []);
    return ids;
}

function checkboxIds(items) {
    const ids = [];
    for (const item of items) {
        if (!isTable(item)) continue;
        if (item.type === 'checkbox') ids.push(item.id);
        if (item.type === 'submenu' && Array.isArray(item.items)) ids.push(...checkboxIds(item.items));
    }
    return ids;
}

function storedKeys(repo, configDoc) {
    const keys = new Set();
    if (!configDoc || !isTable(configDoc.value)) return keys;
    if (typeof configDoc.value.window?.title_bar === 'boolean') keys.add('title_bar');
    if (!isTable(configDoc.value.field)) return keys;
    for (const [id, field] of Object.entries(configDoc.value.field)) {
        if (isStored(repo, field)) keys.add(typeof field.config_key === 'string' ? field.config_key : id);
    }
    return keys;
}

function routesFor(id, action, manifest, socket) {
    const runtime = isTable(manifest.runtime) ? manifest.runtime : null;
    const command = typeof runtime?.command === 'string' ? runtime.command : null;
    const daemon = isTable(manifest.daemon) ? manifest.daemon : null;
    const routes = [];
    if (socket) routes.push({ token: id, via: 'the daemon socket' });
    if (command && (!socket || daemon.command !== command)) {
        const args = Array.isArray(action.args) ? action.args.map(String) : [id];
        routes.push({ token: args[0], via: `\`${[command, ...args].join(' ')}\`` });
    }
    return routes;
}

function manifestFindings(repo, dir, docs) {
    const doc = docs['plugin.toml'];
    const manifest = doc.value;
    const lines = doc.lines;
    const out = [];
    const facts = pluginFacts(repo, dir);
    const actions = isTable(manifest.action) ? manifest.action : {};
    const hasConfig = repo.read(`${dir}/qol-config.toml`) !== null;
    const capabilities = isTable(manifest.capabilities) ? manifest.capabilities : {};
    const daemon = isTable(manifest.daemon) ? manifest.daemon : null;
    const socket = Boolean(daemon && daemon.enabled === true && typeof daemon.socket === 'string');
    const runtime = isTable(manifest.runtime) ? manifest.runtime : null;
    const stored = storedKeys(repo, docs['qol-config.toml']);
    const actionLine = id => toml.keyLine(lines, actions, id);

    for (const [id, action] of Object.entries(actions)) {
        if (!isTable(action)) continue;
        const kind = action.kind ?? 'run';
        if (kind === 'toggle-config' && !stored.has(action.config_key)) {
            out.push(finding(doc.file, actionLine(id), 'toggle', id, `[action.${id}] toggles config_key ${JSON.stringify(action.config_key ?? null)}, which no stored qol-config.toml field declares`));
        }
        if (!EXECUTABLE_KINDS.has(kind) || (kind === 'settings' && hasConfig)) continue;
        if (isTable(action.switch) && action.switch.query !== undefined) continue;
        const routes = routesFor(id, action, manifest, socket);
        if (routes.length === 0) {
            out.push(finding(doc.file, actionLine(id), 'target', id, `[action.${id}] has no enabled [daemon] socket and no [runtime] command, so the tray cannot run it`));
        } else if (!routes.some(route => route.token === undefined || mentions(facts.strings, route.token))) {
            const how = routes.map(route => `as "${route.token}" through ${route.via}`).join(' or ');
            const tokens = [...new Set(routes.map(route => `"${route.token}"`))].join(' or ');
            out.push(finding(doc.file, actionLine(id), 'dispatch', id, `[action.${id}] reaches the plugin ${how}, but neither ${dir}/src nor its path dependencies mention ${tokens} outside tests`));
        }
    }

    const executable = executableIds(manifest);
    const seen = new Set();
    for (const shortcut of Array.isArray(manifest.shortcuts) ? manifest.shortcuts : []) {
        if (!isTable(shortcut)) continue;
        const line = toml.tableLine(lines, shortcut);
        const target = typeof shortcut.action === 'string' ? shortcut.action : 'open';
        if (!executable.has(target)) {
            out.push(finding(doc.file, line, 'shortcut', String(shortcut.id), `[[shortcuts]] ${shortcut.id} runs action "${target}", which plugin.toml does not declare as run or settings`));
        }
        if (target !== 'open' && shortcut.export_to_launcher !== false && dir !== KEYMAP) {
            out.push(finding(doc.file, line, 'launcherExport', String(shortcut.id), `[[shortcuts]] ${shortcut.id} puts [action.${target}] in the launcher by hand`));
        }
        if (seen.has(shortcut.id)) out.push(finding(doc.file, line, 'duplicate', String(shortcut.id), `[[shortcuts]] id "${shortcut.id}" appears more than once`));
        seen.add(shortcut.id);
    }

    const builds = facts.bins.size ? [...facts.bins].sort().join(', ') : 'no binary';
    if (typeof runtime?.command === 'string' && !facts.bins.has(runtime.command)) {
        out.push(finding(doc.file, toml.keyLine(lines, runtime, 'command'), 'binary', 'runtime', `[runtime] command = "${runtime.command}", but ${dir}/Cargo.toml builds ${builds}`));
    }
    if (daemon && typeof daemon.command === 'string' && !facts.bins.has(daemon.command)) {
        out.push(finding(doc.file, toml.keyLine(lines, daemon, 'command'), 'binary', 'daemon', `[daemon] command = "${daemon.command}", but ${dir}/Cargo.toml builds ${builds}`));
    }
    const dependencies = isTable(manifest.dependencies) && Array.isArray(manifest.dependencies.binaries) ? manifest.dependencies.binaries : [];
    for (const dependency of dependencies) {
        if (isTable(dependency) && typeof dependency.name === 'string' && !facts.bins.has(dependency.name)) {
            out.push(finding(doc.file, toml.tableLine(lines, dependency), 'binary', `dependency:${dependency.name}`, `[[dependencies.binaries]] name = "${dependency.name}", but ${dir}/Cargo.toml builds ${builds}`));
        }
    }

    const marks = markNames(repo);
    const info = isTable(manifest.plugin) ? manifest.plugin : {};
    if (marks && typeof info.icon === 'string' && !marks.has(info.icon)) {
        out.push(finding(doc.file, toml.keyLine(lines, info, 'icon'), 'icon', 'icon', `[plugin] icon = "${info.icon}" is not a qol_theme mark name, so the launcher and the settings rail fall back to the QoL mark`));
    }

    const doctorLine = toml.keyLine(lines, capabilities, 'doctor') || toml.keyLine(lines, manifest, 'capabilities');
    if (capabilities.doctor === true && !facts.doctorWired && !facts.ownStrings.has('doctor')) {
        out.push(finding(doc.file, doctorLine, 'doctor', 'declared', `[capabilities] doctor = true, but ${dir}/src registers no doctor checks, so the tray's doctor gets nothing from it`));
    }
    if (capabilities.doctor !== true && facts.doctorWired) {
        out.push(finding(doc.file, doctorLine, 'doctor', 'undeclared', `${dir}/src registers doctor checks, but [capabilities] doctor is not true, so the tray never runs them`));
    }

    const items = isTable(manifest.menu) && Array.isArray(manifest.menu.items) ? manifest.menu.items : [];
    const itemsLine = items.length ? toml.keyLine(lines, manifest.menu, 'items') : 0;
    if (Object.keys(actions).length && items.length) {
        out.push(finding(doc.file, itemsLine, 'menu', 'items', `[menu] items holds ${items.length} ${items.length === 1 ? 'entry' : 'entries'}, but plugin.toml declares [action.*], so the tray reads only the actions and never shows these`));
    } else {
        for (const id of checkboxIds(items)) {
            out.push(finding(doc.file, itemsLine, 'menu', `checkbox:${id}`, `[menu] checkbox "${id}" is never shown, because the tray turns only action and submenu entries into actions`));
        }
    }

    const declarations = isTable(manifest.config) ? manifest.config : {};
    const scopes = isTable(declarations.scope) ? declarations.scope : {};
    for (const name of Object.keys(scopes)) {
        if (![...stored].some(key => key === name || key.startsWith(`${name}.`))) {
            out.push(finding(doc.file, toml.keyLine(lines, scopes, name), 'scope', name, `[config] scope.${name} names no stored qol-config.toml key or parent of one, so the scope applies to nothing`));
        }
    }
    return out;
}

function chainMatches(schema, segments) {
    const matches = [];
    for (const defs of schema.types.values()) {
        for (const def of defs) {
            if (def.kind === 'struct' && def.deserialize) walkChain(schema, def, segments, 0, matches, new Set());
        }
    }
    return matches;
}

function walkChain(schema, def, segments, index, matches, seen) {
    if (seen.has(def)) return;
    seen.add(def);
    const members = rust.structMembers(schema, def);
    const entry = members.byWire.get(segments[index]);
    if (!entry) {
        if (index > 0 && members.catchAll.length) matches.push(true);
        return;
    }
    if (index === segments.length - 1) {
        matches.push(entry.field);
        return;
    }
    descend(schema, rust.shapeOf(schema, entry.field.type, entry.field.file), segments, index + 1, matches, seen);
}

function descend(schema, shape, segments, index, matches, seen) {
    if (shape.kind === 'option') return descend(schema, rust.shapeOf(schema, shape.item, shape.fromFile), segments, index, matches, seen);
    if (shape.kind === 'struct') return walkChain(schema, shape.def, segments, index, matches, new Set(seen));
    if (shape.kind === 'map') {
        if (index === segments.length - 1) {
            matches.push(true);
            return undefined;
        }
        return descend(schema, rust.shapeOf(schema, shape.value, shape.fromFile), segments, index + 1, matches, seen);
    }
    if (shape.kind === 'any') matches.push(true);
    return undefined;
}

function bindingGap(facts, key) {
    const segments = key.split('.');
    const matches = chainMatches(facts.schema, segments);
    if (matches.some(match => match === true || facts.reads.has(match.rust))) return null;
    if (matches.length) {
        const names = [...new Set(matches.map(match => match.rust))].join(', ');
        return `binds to the field ${names}, which no code outside tests reads`;
    }
    if (facts.strings.has(key) || facts.strings.has(segments[segments.length - 1])) return null;
    return 'matches no Deserialize struct field and no string';
}

function readerFiles(facts, key) {
    const segments = key.split('.');
    const matches = chainMatches(facts.schema, segments);
    if (matches.includes(true)) return [];
    if (matches.length) {
        const names = new Set(matches.map(match => match.rust));
        return facts.sources.filter(source => [...names].some(name => source.reads.has(name)));
    }
    return facts.sources.filter(source => source.strings.has(key) || source.strings.has(segments[segments.length - 1]));
}

function useGap(repo, facts, dir, key) {
    const segments = key.split('.');
    const leaf = segments[segments.length - 1];
    const matches = chainMatches(facts.schema, segments);
    const fields = matches.filter(match => match !== true);
    if (!fields.length) {
        const named = facts.sources.some(source => !settingUse.isConfigCode(source.file) && (source.strings.has(key) || source.strings.has(leaf) || source.uses.has(leaf)));
        return named ? null : 'is named only by the config code itself';
    }
    const home = [...new Set([dir, ...fields.map(field => settingUse.crateDir(field.file))])];
    return settingUse.pluginGap(repo, facts.sources, [...new Set(fields.map(field => field.rust))], home);
}

function platformOf(dir, file) {
    const inside = file.startsWith(`${dir}/`) ? file.slice(dir.length + 1) : file;
    const parts = inside.replace(/\.rs$/, '').split('/');
    return parts.find(part => PLATFORM_OS.has(part)) ?? null;
}

function declaredPlatforms(field, section) {
    const lists = [field.platforms, section?.platforms].filter(list => Array.isArray(list) && list.length);
    if (!lists.length) return null;
    return lists.reduce((kept, list) => kept.filter(os => list.includes(os)));
}

function platformGap(facts, dir, key, field, section) {
    const files = readerFiles(facts, key);
    if (!files.length) return null;
    const systems = files.map(source => platformOf(dir, source.file));
    if (systems.includes(null)) return null;
    const covered = new Set(systems);
    const where = [...new Set(files.map(source => source.file))].sort().join(', ');
    const declared = declaredPlatforms(field, section);
    if (!declared) {
        if (covered.size === PLATFORM_OS.size) return null;
        return `is read only in ${where} (${[...covered].sort().join(', ')} code), but neither the field nor its section declares platforms, so the other systems show a setting that does nothing`;
    }
    const extra = declared.filter(os => !covered.has(os));
    if (extra.length) {
        return `declares platforms ${extra.join(', ')}, but it is read only in ${where} (${[...covered].sort().join(', ')} code), so there it does nothing`;
    }
    return null;
}

function statusFindings(doc, dir, facts, fields) {
    const out = [];
    if (!facts.hasOwnSource) return out;
    for (const [id, field] of Object.entries(fields)) {
        if (!isTable(field)) continue;
        for (const map of ['label_map', 'tone_map']) {
            if (!isTable(field[map])) continue;
            for (const state of Object.keys(field[map])) {
                if (BOOLEAN_STATES.has(state) || facts.ownStrings.has(state) || facts.ownWires.has(state)) continue;
                if (map === 'tone_map' && isTable(field.label_map) && state in field.label_map) continue;
                const line = toml.keyLine(doc.lines, field, map) || toml.keyLine(doc.lines, fields, id);
                out.push(finding(doc.file, line, 'statusValue', `${id}:${state}`, `[field.${id}] ${map} maps the state "${state}", but no string or serialized enum variant in ${dir}/src outside tests emits it`));
            }
        }
    }
    return out;
}

function quietFindings(doc, fields) {
    const out = [];
    for (const [id, field] of Object.entries(fields)) {
        if (!isTable(field) || field.type !== 'status') continue;
        if (Array.isArray(field.hide_values) && field.hide_values.length > 0) continue;
        out.push(finding(doc.file, toml.keyLine(doc.lines, fields, id), 'statusQuiet', id, `[field.${id}] is a status field with no hide_values, so its row is always shown`));
    }
    return out;
}

function emptyFindings(doc, fields) {
    const out = [];
    for (const [id, field] of Object.entries(fields)) {
        if (!isTable(field) || typeof field.empty_message !== 'string' || namesWhatIsMissing(field.empty_message)) continue;
        const line = toml.keyLine(doc.lines, field, 'empty_message') || toml.keyLine(doc.lines, fields, id);
        out.push(finding(doc.file, line, 'emptyList', id, `[field.${id}] words its empty list "${field.empty_message}"`));
    }
    return out;
}

function plainBoundedNumber(entry, kindKey) {
    return isTable(entry) && entry[kindKey] === 'number' && typeof entry.min === 'number' && typeof entry.max === 'number' && entry.variant !== SLIDER_VARIANT && !RETIRED_SLIDERS.has(entry.variant);
}

function sliderFindings(doc, fields) {
    const out = [];
    for (const [id, field] of Object.entries(fields)) {
        if (!isTable(field)) continue;
        if (RETIRED_SLIDERS.has(field.variant)) {
            out.push(finding(doc.file, toml.keyLine(doc.lines, fields, id), 'retiredSlider', id, `[field.${id}] uses the retired variant "${field.variant}" instead of the one slider`));
        }
        if (field.hidden !== true && plainBoundedNumber(field, 'type')) {
            out.push(finding(doc.file, toml.keyLine(doc.lines, fields, id), 'numberSlider', id, `[field.${id}] is a number with a min and a max but no slider variant, so it shows as a bare number well`));
        }
        const controls = Array.isArray(field.row_controls) ? field.row_controls : [];
        controls.forEach((control, index) => {
            const name = isTable(control) && typeof control.label === 'string' ? control.label : String(index);
            const line = () => toml.keyLine(doc.lines, control, 'control') || toml.keyLine(doc.lines, fields, id);
            if (isTable(control) && RETIRED_SLIDERS.has(control.variant)) {
                out.push(finding(doc.file, line(), 'retiredSlider', `${id}:control:${name}`, `[[field.${id}.row_controls]] "${name}" uses the retired variant "${control.variant}" instead of the one slider`));
                return;
            }
            if (!plainBoundedNumber(control, 'control')) return;
            out.push(finding(doc.file, line(), 'numberSlider', `${id}:control:${name}`, `[[field.${id}.row_controls]] "${name}" is a number with a min and a max but no slider variant, so it shows as a bare number well`));
        });
    }
    return out;
}

function filled(value) {
    return typeof value === 'string' && value.trim() !== '';
}

function pluginNames(repo) {
    return repo.memo('pluginNames', () => pluginDirs(repo).map(dir => parseToml(repo.read(`${dir}/plugin.toml`))?.plugin?.name).filter(filled));
}

function nameFinding(repo, doc, table, key, subject) {
    const name = table[key];
    if (typeof name !== 'string') return [];
    const wanted = sentenceCase(name, pluginNames(repo));
    if (wanted === name) return [];
    return [finding(doc.file, toml.keyLine(doc.lines, table, key), 'nameCase', subject, `${subject} is named "${name}" instead of "${wanted}"`)];
}

function nameFindings(repo, doc) {
    const { action, shortcuts } = doc.value;
    const actions = Object.entries(isTable(action) ? action : {}).filter(([, entry]) => isTable(entry));
    const entries = (Array.isArray(shortcuts) ? shortcuts : []).filter(isTable);
    return [
        ...actions.flatMap(([id, entry]) => nameFinding(repo, doc, entry, 'label', `[action.${id}]`)),
        ...entries.flatMap(entry => nameFinding(repo, doc, entry, 'name', `[[shortcuts]] ${entry.id}`)),
    ];
}

function actionTakes(repo, keys) {
    return repo.memo(`actionTakes:${Object.keys(keys)}`, () => {
        const probe = { action: { probe: { label: 'probe', ...keys } } };
        const result = rust.checkDocument(contractSchema(repo), CONTRACT_TYPES['plugin.toml'], probe);
        return Boolean(result) && !result.problems.some(problem => problem.kind === 'unknown');
    });
}

function partsGap(action, namedBySwitch) {
    const builtElsewhere = (action.kind === 'settings' && 'is a settings action') || (namedBySwitch && 'is one side of a switch');
    if (builtElsewhere) {
        const given = NAME_PARTS.filter(part => action[part] !== undefined);
        return given.length ? `${builtElsewhere}, so ${given.join(' and ')} would name it twice` : null;
    }
    const missing = NAME_PARTS.filter(part => !filled(action[part]));
    return missing.length ? `has no ${missing.join(' and no ')}` : null;
}

function namePartFindings(repo, doc) {
    if (!actionTakes(repo, { verb: 'open', thing: 'probe' })) return [];
    const actions = isTable(doc.value.action) ? doc.value.action : {};
    const sides = switchSides(actions);
    return tables(actions).map(([id, action]) => [id, partsGap(action, sides.has(id))]).filter(([, gap]) => gap)
        .map(([id, gap]) => finding(doc.file, toml.keyLine(doc.lines, actions, id), 'nameParts', id, `[action.${id}] ${gap}`));
}

function listedVerbs(repo, list) {
    return repo.memo(`verbs:${list}`, () => {
        const source = repo.read(VERB_LISTS) ?? '';
        const body = source.match(new RegExp(`const ${list}: \\[Verb; \\d+\\] = \\[([^\\]]*)\\]`));
        if (!body) return null;
        return new Set([...body[1].matchAll(/Verb::(\w+)/g)].map(([, name]) => name.replace(/\B[A-Z]/g, letter => `-${letter}`).toLowerCase()));
    });
}

function heldGap(action, steps, glides) {
    if (glides.has(action.verb)) return action.while_held === true ? null : `is named with "${action.verb}", which only makes sense while its key is down, but has no while_held = true`;
    if (action.while_held === true) return `has while_held = true, but "${action.verb}" makes sense without a held key`;
    if (steps.has(action.verb) === (action.continuous === true)) return null;
    return steps.has(action.verb)
        ? `is named with "${action.verb}", one step up or down, but a held key runs it only once`
        : `has continuous = true, but "${action.verb}" is no step up or down`;
}

function heldKeyFindings(repo, doc) {
    const [steps, glides] = ['STEPS', 'GLIDES'].map(list => listedVerbs(repo, list));
    if (!steps || !glides) return [];
    const actions = isTable(doc.value.action) ? doc.value.action : {};
    return tables(actions).filter(([, action]) => filled(action.verb)).map(([id, action]) => [id, heldGap(action, steps, glides)]).filter(([, gap]) => gap)
        .map(([id, gap]) => finding(doc.file, toml.keyLine(doc.lines, actions, id), 'heldKey', id, `[action.${id}] ${gap}`));
}

function hiddenActions(repo, actions) {
    const shown = repo.memo('verbs:seen', () => told.shownVerbs(repo.read(VERB_LISTS) ?? ''));
    if (!shown) return [];
    const sides = new Map(tables(actions).filter(([, action]) => isTable(action.switch)).flatMap(([, action]) => [action.switch.on, action.switch.off].map(side => [side, action.result])));
    return tables(actions).filter(([id, action]) => onKeys(action) && (filled(action.verb) || sides.has(id)))
        .filter(([id, action]) => ((action.result ?? sides.get(id))?.seen ?? (shown.has(action.verb) ? 'on-screen' : 'hidden')) === 'hidden').map(([id]) => id);
}

function toldFindings(repo, dir, doc) {
    const actions = isTable(doc.value.action) ? doc.value.action : {};
    const hidden = hiddenActions(repo, actions);
    if (!hidden.length) return [];
    const plugin = repo.memo(`plugin:${dir}\0told`, () => told.readPlugin(rustFiles(repo, `${dir}/src`), repo.read));
    return hidden.flatMap(id => {
        const queued = told.queuedAt(plugin, id);
        const card = told.cardAt(plugin, id);
        return [
            ...(queued ? [finding(queued.file, queued.line, 'unanswered', id, `[action.${id}] is only queued here, so qol cannot say whether it worked`)] : []),
            ...(card ? [finding(card.file, card.line, 'toldTwice', id, `[action.${id}] shows its own card here`)] : []),
        ];
    });
}

function inputSenders(value) {
    if (Array.isArray(value)) return value.flatMap(inputSenders);
    if (!isTable(value)) return [];
    const own = typeof value.action === 'string' && isTable(value.input) ? [value.action] : [];
    return [...own, ...Object.values(value).flatMap(inputSenders)];
}

function loneActionFindings(docs) {
    const doc = docs['plugin.toml'];
    const actions = isTable(doc.value.action) ? doc.value.action : {};
    const declared = docs['qol-runtime.toml']?.value?.action;
    const sent = new Set(inputSenders(docs['qol-config.toml']?.value));
    const out = [];
    for (const [id, action] of Object.entries(actions)) {
        if (!isTable(action) || action.hotkey === false) continue;
        const takes = isTable(declared) && isTable(declared[id]?.input) ? Object.keys(declared[id].input) : [];
        if (!takes.length && !sent.has(id)) continue;
        const source = takes.length ? `qol-runtime.toml says it takes ${takes.join(', ')}` : 'a qol-config.toml row sends it input';
        out.push(finding(doc.file, toml.keyLine(doc.lines, actions, id), 'loneAction', id, `[action.${id}] can be picked for a hotkey, but ${source}`));
    }
    return out;
}

function tables(value) {
    return Object.entries(isTable(value) ? value : {}).filter(([, entry]) => isTable(entry));
}

function switchSides(actions) {
    return new Set(tables(actions).filter(([, action]) => isTable(action.switch)).flatMap(([, action]) => [action.switch.on, action.switch.off]));
}

function onKeys(action) {
    return isTable(action) && (action.kind ?? 'run') === 'run' && action.hotkey !== false;
}

function switchGap(actions, action) {
    const { on, off, query, value } = action.switch;
    const missing = [on, off].find(id => !onKeys(actions[id]));
    if (missing !== undefined || on === undefined || off === undefined) return `names "${missing}", which is not an action a key can run`;
    if (on === off) return `runs "${on}" for both On and Off`;
    if ((query === undefined) !== (value === undefined)) return 'names a query without its value, or a value without its query';
    return null;
}

function stateGap(queries, { query, value }) {
    if (!filled(query) && !filled(value)) return 'names no query and value';
    if (filled(query) && !queries.has(query)) return `reads "${query}", which qol-runtime.toml does not declare as a query`;
    return null;
}

function saysState(text, thing) {
    const words = text.trim().toLowerCase();
    return filled(thing) && words.startsWith(`${thing.trim().toLowerCase()} `) && /^( \w+)? (on|off)$/.test(words.slice(thing.trim().length));
}

function systemNames(systems) {
    return systems.map(system => worksHere.LABELS[system]).join(' and ');
}

function actionUses(table, path, found = []) {
    if (Array.isArray(table)) table.forEach((entry, index) => actionUses(entry, `${path}[${index}]`, found));
    if (!isTable(table)) return found;
    for (const key of ['action', 'active_action']) if (filled(table[key])) found.push({ table, key, path, action: table[key] });
    for (const [key, entry] of Object.entries(table)) actionUses(entry, `${path}.${key}`, found);
    return found;
}

function elsewhereFindings(repo, dir, docs) {
    if (!actionTakes(repo, { platforms: ['linux'] })) return [];
    const doc = docs['plugin.toml'];
    const actions = isTable(doc.value.action) ? doc.value.action : {};
    const listed = worksHere.SYSTEMS.filter(system => (doc.value.plugin?.platforms ?? worksHere.SYSTEMS).includes(system));
    const offered = narrowed => listed.filter(system => (narrowed ?? listed).includes(system));
    const { raw, made } = worksHere.refusals({ files: rustFiles(repo, `${dir}/src`), read: repo.read, listed });
    const out = raw.map(entry => finding(entry.file, entry.line, 'rawRefusal', entry.what, `${entry.what} on ${systemNames(entry.systems)}`));
    for (const claim of made) {
        for (const id of claim.actions.filter(id => !isTable(actions[id]))) out.push(finding(claim.file, claim.line, 'rawRefusal', id, `NotHere names "${id}", which plugin.toml does not declare`));
    }
    for (const [id, action] of tables(actions)) {
        const line = toml.keyLine(doc.lines, actions, id);
        for (const system of listed) {
            const claim = made.find(entry => entry.systems.includes(system) && entry.actions.includes(id));
            const offers = offered(action.platforms).includes(system);
            if (claim && offers) out.push(finding(doc.file, line, 'elsewhere', `${id}:${system}`, `[action.${id}] is offered on ${systemNames([system])}, where ${claim.file}:${claim.line} says it cannot run`));
            if (!claim && !offers) out.push(finding(doc.file, line, 'elsewhere', `${id}:${system}`, `[action.${id}] is not offered on ${systemNames([system])}, but no NotHere there says why`));
        }
    }
    const lost = (action, platforms) => offered(platforms).filter(system => isTable(actions[action]) && !offered(actions[action].platforms).includes(system));
    const judge = (file, lines, use, platforms) => {
        const gone = lost(use.action, platforms);
        if (gone.length) out.push(finding(file, toml.keyLine(lines, use.table, use.key), 'elsewhere', `${use.path}:${use.action}`, `${use.path} leads to "${use.action}" on ${systemNames(gone)}, where it cannot run`));
    };
    for (const key of ['shortcuts', 'default_for', 'launcher']) for (const use of actionUses(doc.value[key], key)) judge(doc.file, doc.lines, use, undefined);
    const config = docs['qol-config.toml'];
    for (const [id, field] of tables(config?.value?.field)) {
        const platforms = declaredPlatforms(field, config.value.section?.[field.section]) ?? undefined;
        for (const use of actionUses(field, `field.${id}`)) if (!filled(use.table.when)) judge(config.file, config.lines, use, platforms);
    }
    return out;
}

function switchStateFindings(repo, dir, docs) {
    const doc = docs['plugin.toml'];
    const actions = isTable(doc.value.action) ? doc.value.action : {};
    const switches = tables(actions).filter(([, action]) => isTable(action.switch));
    if (!switches.length) return [];
    const declared = docs['qol-runtime.toml']?.value?.query;
    const queries = new Set(isTable(declared) ? Object.keys(declared) : []);
    const said = [...pluginFacts(repo, dir).ownStrings];
    const report = (id, rule, message) => finding(doc.file, toml.keyLine(doc.lines, actions, id), rule, id, `[action.${id}] ${message}`);
    return switches.flatMap(([id, action]) => {
        const gap = stateGap(queries, action.switch);
        const echo = said.find(text => saysState(text, action.thing));
        return [
            ...(gap ? [report(id, 'switchState', gap)] : []),
            ...(echo ? [report(id, 'switchEcho', `is announced by the plugin itself as "${echo}"`)] : []),
        ];
    });
}

function settingSwitchGap(switches, field) {
    const { action: on, active_action: off, active_query: query, active_value_from: value } = field;
    if (on === off) return `runs "${on}" both ways, so no action turns it on or off for sure`;
    const match = switches.find(([, entry]) => entry.switch.on === on && entry.switch.off === off);
    if (!match) return `switches between "${on}" and "${off}", and no action in plugin.toml puts it on a key`;
    const [id, { switch: declared }] = match;
    if (declared.query === undefined || (declared.query === query && declared.value === value)) return null;
    return `reads ${query}.${value}, but [action.${id}] reads ${declared.query}.${declared.value}`;
}

function switchFindings(docs) {
    const doc = docs['plugin.toml'];
    const actions = isTable(doc.value.action) ? doc.value.action : {};
    const entries = tables(actions);
    const switches = entries.filter(([, action]) => isTable(action.switch));
    const report = (id, message) => finding(doc.file, toml.keyLine(doc.lines, actions, id), 'switchKey', id, `[action.${id}] ${message}`);
    const out = switches.map(([id, action]) => [id, switchGap(actions, action)]).filter(([, gap]) => gap).map(([id, gap]) => report(id, gap));
    const config = docs['qol-config.toml'];
    const fields = isTable(config?.value?.field) ? config.value.field : {};
    for (const [id, field] of tables(fields)) {
        if (![field.action, field.active_action, field.active_query, field.active_value_from].every(filled)) continue;
        const gap = settingSwitchGap(switches, field);
        if (gap) out.push(finding(config.file, toml.keyLine(config.lines, fields, id), 'switchKey', id, `[field.${id}] ${gap}`));
    }
    return out;
}

function pictureGap(taken, name, picture) {
    if (!filled(picture)) return 'has no picture, so its tile shows letters';
    if (/^(?:numbered:\d+:)?letters(?::|$)/.test(picture)) return `shows letters ("${picture}")`;
    if (taken.has(picture)) return `has the same picture as ${taken.get(picture)} ("${picture}")`;
    taken.set(picture, name);
    return null;
}

function actionPictureFindings(doc) {
    const actions = isTable(doc.value.action) ? doc.value.action : {};
    const entries = tables(actions);
    const sides = switchSides(actions);
    const taken = new Map();
    const out = [];
    for (const [id, action] of entries) {
        if (action.hotkey === false || sides.has(id)) continue;
        const gap = pictureGap(taken, `[action.${id}]`, action.picture);
        if (gap) out.push(finding(doc.file, toml.keyLine(doc.lines, actions, id), 'ownPicture', id, `[action.${id}] ${gap}`));
    }
    return out;
}

function optionPictureFindings(doc, fields) {
    const out = [];
    for (const [id, field] of tables(fields)) {
        const finds = field.type === 'list' && isTable(field.lead);
        if (field.type !== 'select' && field.type !== 'string_array' && !finds) continue;
        const listed = Array.isArray(field.options) ? field.options : [];
        const named = filled(field.query) && isTable(field.option_labels) ? Object.keys(field.option_labels) : [];
        const pictures = isTable(field.option_pictures) ? field.option_pictures : {};
        const line = key => (key in pictures && toml.keyLine(doc.lines, pictures, key)) || toml.keyLine(doc.lines, fields, id);
        const taken = new Map();
        for (const option of new Set([...listed, ...named])) {
            const gap = pictureGap(taken, `"${option}"`, pictures[option]);
            if (gap) out.push(finding(doc.file, line(option), 'ownPicture', `${id}:${option}`, `[field.${id}] option "${option}" ${gap}`));
        }
        if (!filled(field.query)) continue;
        const gap = pictureGap(new Map(), id, field.lookup_picture);
        if (gap) out.push(finding(doc.file, toml.keyLine(doc.lines, fields, id), 'lookupPicture', id, `[field.${id}] finds its choices with "${field.query}", but a choice that brings no picture ${filled(field.lookup_picture) ? gap : 'has no lookup_picture to fall back on'}`));
    }
    return out;
}

function headerFindings(doc, fields, sections) {
    const out = [];
    const config = doc.value;
    const entries = Object.entries(fields).filter(([, field]) => isTable(field));
    for (const [id, section] of Object.entries(sections)) {
        if (!isTable(section)) continue;
        if (!filled(section.description)) {
            out.push(finding(doc.file, toml.keyLine(doc.lines, section, 'description'), 'subHeader', id, `[section.${id}] has no description, so its header shows no sub header`));
        }
        const rows = entries.filter(([, field]) => field.section === id);
        const label = typeof section.label === 'string' ? section.label.trim().toLowerCase() : null;
        if (rows.length === 1 && label !== null && typeof rows[0][1].label === 'string' && rows[0][1].label.trim().toLowerCase() === label) {
            out.push(finding(doc.file, toml.keyLine(doc.lines, section, 'label'), 'redundantHeader', id, `[section.${id}] label "${section.label}" equals the label of its only field [field.${rows[0][0]}], so the settings panel drops the header`));
        }
    }
    if (entries.some(([, field]) => field.section === undefined) && !filled(config.description)) {
        out.push(finding(doc.file, toml.keyLine(doc.lines, config, 'description'), 'subHeader', 'root', 'fields outside every section show under a General header, but the top-level description that serves as its sub header is empty'));
    }
    return out;
}

function configFindings(repo, dir, docs) {
    const doc = docs['qol-config.toml'];
    const config = doc.value;
    const out = [];
    if (!isTable(config)) return out;
    const facts = pluginFacts(repo, dir);
    const fields = isTable(config.field) ? config.field : {};
    const sections = isTable(config.section) ? config.section : {};
    const manifest = docs['plugin.toml'] && isTable(docs['plugin.toml'].value) ? docs['plugin.toml'].value : null;
    const executable = manifest ? executableIds(manifest) : null;
    for (const [id, section] of Object.entries(sections)) {
        if (!executable || !isTable(section) || !Array.isArray(section.actions)) continue;
        for (const action of section.actions) {
            if (!executable.has(action)) {
                out.push(finding(doc.file, toml.keyLine(doc.lines, section, 'actions'), 'sectionAction', `${id}:${action}`, `[section.${id}] actions lists "${action}", which plugin.toml does not declare as run or settings`));
            }
        }
    }
    out.push(...headerFindings(doc, fields, sections));
    for (const [id, field] of Object.entries(fields)) {
        if (!isStored(repo, field)) continue;
        const key = typeof field.config_key === 'string' ? field.config_key : id;
        const gap = bindingGap(facts, key);
        if (gap) {
            out.push(finding(doc.file, toml.keyLine(doc.lines, fields, id), 'binding', id, `[field.${id}] stores "${key}", which ${gap} in ${dir}/src or its path dependencies`));
            continue;
        }
        const unused = useGap(repo, facts, dir, key);
        if (unused) out.push(finding(doc.file, toml.keyLine(doc.lines, fields, id), 'settingUse', id, `[field.${id}] stores "${key}", which ${unused}`));
        const scope = platformGap(facts, dir, key, field, sections[field.section]);
        if (scope) out.push(finding(doc.file, toml.keyLine(doc.lines, fields, id), 'platformScope', id, `[field.${id}] stores "${key}", which ${scope}`));
    }
    out.push(...statusFindings(doc, dir, facts, fields));
    out.push(...quietFindings(doc, fields));
    out.push(...emptyFindings(doc, fields));
    out.push(...sliderFindings(doc, fields));
    return out;
}

function runtimeFindings(repo, dir, doc) {
    const out = [];
    if (!isTable(doc.value)) return out;
    const facts = pluginFacts(repo, dir);
    for (const table of ['action', 'query']) {
        const entries = isTable(doc.value[table]) ? doc.value[table] : {};
        for (const id of Object.keys(entries)) {
            if (!mentions(facts.strings, id)) {
                out.push(finding(doc.file, toml.keyLine(doc.lines, entries, id), 'unhandled', `${table}.${id}`, `[${table}.${id}] is declared, but neither ${dir}/src nor its path dependencies mention "${id}" outside tests, so nothing answers it`));
            }
        }
    }
    return out;
}

function computeFindings(repo, dir) {
    const findings = [];
    const docs = {};
    for (const name of Object.keys(CONTRACT_TYPES)) {
        const file = `${dir}/${name}`;
        const text = repo.read(file);
        if (text === null) continue;
        try {
            docs[name] = { file, ...toml.parse(text) };
        } catch (error) {
            findings.push(finding(file, error.line, 'parse', 'parse', error.message.replace(/ \(line \d+\)$/, '')));
        }
    }
    for (const [name, doc] of Object.entries(docs)) findings.push(...schemaFindings(repo, doc, CONTRACT_TYPES[name]));
    if (docs['plugin.toml'] && isTable(docs['plugin.toml'].value)) {
        findings.push(...manifestFindings(repo, dir, docs), ...loneActionFindings(docs));
        if (dir !== KEYMAP) findings.push(...nameFindings(repo, docs['plugin.toml']), ...namePartFindings(repo, docs['plugin.toml']), ...heldKeyFindings(repo, docs['plugin.toml']), ...switchFindings(docs), ...switchStateFindings(repo, dir, docs), ...elsewhereFindings(repo, dir, docs), ...toldFindings(repo, dir, docs['plugin.toml']), ...actionPictureFindings(docs['plugin.toml']));
    }
    if (docs['qol-config.toml']) findings.push(...configFindings(repo, dir, docs));
    if (docs['qol-config.toml'] && dir !== KEYMAP) findings.push(...optionPictureFindings(docs['qol-config.toml'], docs['qol-config.toml'].value.field));
    if (docs['qol-runtime.toml']) findings.push(...runtimeFindings(repo, dir, docs['qol-runtime.toml']));
    return findings;
}

function pluginFindings(repo, dir) {
    return repo.memo(`findings:${dir}`, () => computeFindings(repo, dir));
}

function trayFindings(repo) {
    return repo.memo('tray', () => {
        const readable = taggedFacts(repo, READER_DIRS.flatMap(dir => rustFiles(repo, dir)));
        const out = [];
        for (const file of repo.list('apps').filter(entry => TRAY_CONTRACT_PATH.test(entry))) {
            let doc;
            try {
                doc = toml.parse(repo.read(file) ?? '');
            } catch (error) {
                out.push(finding(file, error.line, 'parse', 'parse', error.message.replace(/ \(line \d+\)$/, '')));
                continue;
            }
            const fields = isTable(doc.value.field) ? doc.value.field : {};
            const stored = Object.keys(fields).filter(id => isStored(repo, fields[id]));
            for (const id of stored) {
                const gap = settingUse.trayGap(repo, readable, stored, id);
                if (gap) out.push(finding(file, toml.keyLine(doc.lines, fields, id), 'settingUse', id, `[field.${id}] stores a setting that ${gap}`));
            }
            out.push(...optionPictureFindings({ file, ...doc }, fields));
        }
        return out;
    });
}

function pluginDirs(repo) {
    const dirs = repo.list('plugins').map(file => /^(plugins\/[^/]+)\/plugin\.toml$/.exec(file)?.[1]).filter(Boolean);
    return [...new Set(dirs)].sort();
}

const rootByDirectory = new Map();

function findRoot(filePath) {
    const start = path.dirname(path.resolve(filePath));
    if (rootByDirectory.has(start)) return rootByDirectory.get(start);
    let dir = start;
    let root = null;
    for (;;) {
        if (fs.existsSync(path.join(dir, ROOT_MARKER)) && fs.existsSync(path.join(dir, 'plugins'))) {
            root = dir;
            break;
        }
        const parent = path.dirname(dir);
        if (parent === dir) break;
        dir = parent;
    }
    rootByDirectory.set(start, root);
    return root;
}

function classify(root, filePath) {
    const rel = relative(root, filePath);
    let match;
    if ((match = CONTRACT_PATH.exec(rel))) return { kind: 'contract', rel, dirs: [match[1]] };
    if (TRAY_CONTRACT_PATH.test(rel)) return { kind: 'contract', rel, dirs: [], tray: true };
    if (rust.isTestFile(path.resolve(root, rel))) return null;
    if ((match = SOURCE_PATH.exec(rel))) return { kind: 'source', rel, dirs: [match[1]] };
    if (rel.endsWith('.rs') && [...SCHEMA_DIRS, MARK_DIR].some(dir => rel.startsWith(`${dir}/`))) return { kind: 'shared', rel, dirs: null, tray: true };
    if (TRAY_READER_PATH.test(rel)) return { kind: 'shared', rel, dirs: [], tray: true };
    return null;
}

function findingsFor(root, target, overrides) {
    const repo = repoFor(root, overrides);
    const found = (target.dirs ?? pluginDirs(repo)).flatMap(dir => pluginFindings(repo, dir));
    return target.tray ? [...found, ...trayFindings(repo)] : found;
}

function identity(entry) {
    return `${entry.file}\0${entry.rule}\0${entry.subject}`;
}

function addedFindings(before, now) {
    const remaining = new Map();
    for (const entry of before) remaining.set(identity(entry), (remaining.get(identity(entry)) ?? 0) + 1);
    return now.filter(entry => {
        const left = remaining.get(identity(entry)) ?? 0;
        if (left === 0) return true;
        remaining.set(identity(entry), left - 1);
        return false;
    });
}

function message(entry, linted = entry.file) {
    const [title, hint] = RULES[entry.rule];
    const where = linted === entry.file ? `line ${entry.line}` : `${entry.file}:${entry.line}`;
    return `${title} in ${path.posix.basename(linted)}: ${entry.detail} (${where}).\n[qol-plugin-contract] ${hint} (${SKILL})`;
}

function deny(filePath, added) {
    const shown = added.slice(0, MAX_LISTED).map(entry => `  - ${entry.file}:${entry.line} ${RULES[entry.rule][0]}: ${entry.detail}`);
    if (added.length > MAX_LISTED) shown.push(`  … and ${added.length - MAX_LISTED} more`);
    const hints = [...new Set(added.map(entry => RULES[entry.rule][1]))];
    const count = added.length === 1 ? 'a plugin contract declaration' : `${added.length} plugin contract declarations`;
    const reason = `This edit to ${path.basename(filePath)} leaves ${count} the code does not honour:\n${shown.join('\n')}\n` +
        `[qol-plugin-contract] ${hints.join('; ')} (${SKILL})`;
    process.stdout.write(JSON.stringify({
        hookSpecificOutput: {
            hookEventName: 'PreToolUse',
            permissionDecision: 'deny',
            permissionDecisionReason: reason,
        },
    }) + '\n');
}

function readStdin() {
    try {
        return fs.readFileSync(0, 'utf8');
    } catch {
        return '';
    }
}

function readExistingFile(filePath) {
    if (lintMode.isTarget(filePath)) return lintMode.baseline();
    try {
        return fs.readFileSync(filePath, 'utf8');
    } catch {
        return null;
    }
}

function applyEdit(content, oldString, newString, replaceAll) {
    if (!oldString || !content.includes(oldString)) return null;
    if (replaceAll) return content.split(oldString).join(newString || '');
    return content.replace(oldString, () => newString || '');
}

function prospectiveContent(tool, input, existing) {
    if (tool === 'Write') return input.content || '';
    const edits = tool === 'Edit' ? [input] : input.edits || [];
    if (existing === null) return null;
    let content = existing;
    for (const edit of edits) {
        const next = applyEdit(content, edit.old_string, edit.new_string, edit.replace_all);
        if (next === null) return null;
        content = next;
    }
    return content;
}

function isStandingCommand(field) {
    if (field.type === 'action') return field.variant === undefined && field.query === undefined;
    if (field.type === 'page') return field.query === undefined && field.action === undefined;
    return field.type === 'list' && isTable(field.lead) && Array.isArray(field.lead.actions);
}

function isPassingNotice(field) {
    return field.hide_when_empty === true || (field.type === 'status' && Array.isArray(field.hide_values));
}

function pageListFindings(rel, text) {
    if (!rel.endsWith('-config.toml') || typeof text !== 'string') return [];
    let doc;
    try {
        doc = toml.parse(text);
    } catch {
        return [];
    }
    const fields = isTable(doc.value.field) ? doc.value.field : {};
    const sections = isTable(doc.value.section) ? doc.value.section : {};
    const pages = new Map();
    for (const [id, field] of Object.entries(fields)) {
        if (!isTable(field) || field.hidden === true || field.detached === true) continue;
        const page = sections[field.section]?.page ?? '';
        if (!pages.has(page)) pages.set(page, { lists: [], beside: [] });
        if (field.type === 'list' && field.inline === true) pages.get(page).lists.push(id);
        else if (!isStandingCommand(field) && !isPassingNotice(field)) pages.get(page).beside.push(id);
    }
    return [...pages.values()].filter(({ lists, beside }) => lists.length > 1 || (lists.length === 1 && beside.length > 0)).map(({ lists, beside }) => {
        const [list] = lists;
        const others = [...lists.slice(1), ...beside].map(id => `[field.${id}]`).join(', ');
        return finding(rel, toml.keyLine(doc.lines, fields, list), 'pageList', list, `[field.${list}] is an inline list on the same page as ${others}`);
    });
}

function applyStepFindings(rel, text) {
    if (!rel.endsWith('/qol-config.toml') || typeof text !== 'string') return [];
    let doc;
    try {
        doc = toml.parse(text);
    } catch {
        return [];
    }
    const out = [];
    const walk = (value, trail, shown = false) => {
        if (Array.isArray(value)) {
            value.forEach((item, index) => walk(item, `${trail}[${index}]`, shown));
            return;
        }
        if (!isTable(value)) return;
        for (const [key, item] of Object.entries(value)) {
            if (typeof item === 'string' && (shown || TEXT_KEY.test(key))) {
                const hit = APPLY_STEP.map(pattern => pattern.exec(item)).find(Boolean);
                if (hit) {
                    const subject = stableSubject(trail ? `${trail}.${key}` : key);
                    out.push(finding(rel, toml.keyLine(doc.lines, value, key), 'applyStep', subject, `${subject} says "${hit[0].replace(/^[.!?:;\s]+/, '')}", which tells the user to restart something or apply for the setting to take effect`));
                }
            } else walk(item, trail ? `${trail}.${key}` : key, key === 'label_map');
        }
    };
    walk(doc.value, '');
    return out;
}

function judge(root, target, absolute, existing, after) {
    const standing = target.kind === 'contract' ? applyStepFindings(target.rel, after) : [];
    if (target.kind === 'contract' && lintMode.active()) standing.push(...pageListFindings(target.rel, after));
    const onlyTray = target.kind === 'shared' && target.dirs?.length === 0;
    if (onlyTray && !lintMode.active() && !settingUse.isPageCode(target.rel) && settingUse.keepsEveryUse(existing, after)) return;
    if (lintMode.active() && existing === null && target.kind === 'contract') {
        const now = findingsFor(root, target, new Map([[absolute, after]])).filter(item => item.file === target.rel);
        for (const entry of [...now, ...standing]) lintMode.report(process.stderr, message(entry));
        return;
    }
    if (lintMode.active() && existing === null && target.kind === 'source') {
        for (const entry of findingsFor(root, target, new Map()).filter(item => item.file === target.rel)) lintMode.report(process.stderr, message(entry));
        return;
    }
    let added = [];
    if (!lintMode.active() || (existing !== null && existing !== after)) {
        const now = findingsFor(root, target, new Map([[absolute, after]]));
        const before = findingsFor(root, target, lintMode.active() ? new Map([[absolute, existing]]) : new Map());
        added = addedFindings(before, now);
    }
    const all = [...standing, ...added];
    if (all.length === 0) return;
    if (lintMode.active()) {
        for (const entry of all) lintMode.report(process.stderr, message(entry, target.rel));
        return;
    }
    deny(absolute, all);
}

function evaluate(payload) {
    const tool = payload.tool_name || '';
    if (!INSPECTED_TOOLS.has(tool)) return;
    const input = payload.tool_input || {};
    const filePath = input.file_path || '';
    if (!CANDIDATE_PATH.test(filePath) || !inQolRepo(filePath)) return;
    const root = findRoot(filePath);
    if (!root) return;
    const target = classify(root, filePath);
    if (!target) return;
    const existing = readExistingFile(filePath);
    const after = prospectiveContent(tool, input, existing);
    if (after === null) return;
    try {
        judge(root, target, path.resolve(filePath), existing, after);
    } finally {
        saveCache(repoFor(root));
    }
}

function lintFile(filePath, content, baseline = null) {
    return lintMode.run(filePath, () => evaluate({
        tool_name: 'Write',
        tool_input: { file_path: filePath, content },
    }), baseline);
}

function main() {
    let payload;
    try {
        payload = JSON.parse(readStdin() || '{}');
    } catch {
        return;
    }
    evaluate(payload);
}

module.exports = { lintFile, LOCATORS: [], pluginFindings, trayFindings, repoFor, pluginDirs, message, saveCache, mentions };

if (require.main === module) {
    try {
        main();
    } catch {}
    process.exit(0);
}
