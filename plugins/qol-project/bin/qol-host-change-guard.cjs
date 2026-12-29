'use strict';

const fs = require('node:fs');
const path = require('node:path');

const serde = require('./rust-serde.cjs');
const added = require('./rust-added.cjs');

const PLACE = /(?:^|[\s"'=>(])(\/etc\/(?:apt|cron[\w.]*|default|environment|grub\.d|mintupdate|modprobe\.d|modules-load\.d|NetworkManager|pam\.d|polkit-1|profile\.d|security|sudoers|sysctl\.d|systemd|udev|X11)\b[^\s"']*|\/etc\/(?:environment|profile|sysctl\.conf|mintupdate\.blacklist)\b|\/Library\/(?:LaunchDaemons|LaunchAgents|PrivilegedHelperTools)\b[^\s"']*|(?:netsh )?advfirewall firewall (?:add|set) rule)/;
const RUNS_AS_ROOT = /\b(?:run_privileged(?:_long)?|spawn_privileged|run_pkexec|run_elevated|run_root|run_script)\s*\(/;
const NEEDS_ROOT = /^(?:\/Library\/|(?:netsh )?advfirewall)/;
const HEAL_IMPL = /\bimpl\b[^{};]*?\bHeal\s+for\s+([A-Za-z_][\w:]*)/g;
const FOLLOWED = ['Startup', 'SettingsChanged'];
const SETTING = /\b(?:profile|config|settings?)\s*::|\bconfig\s*\./;
const PLAIN_PARTS = new Set(['platform', 'linux', 'macos', 'windows', 'mod', 'lib', 'main', 'policy', 'fallback', 'unsupported']);

const BY_HAND = new Map([
    ['libs/host-fixes/src/udev/platform/mod.rs', 'qol-monitor grant'],
    ['plugins/controllers/src/fixes/platform/linux.rs', 'Fix driver'],
    ['plugins/keyremap/src/platform/macos/hid_helper/install.rs', 'the keyremap helper install'],
    ['plugins/pointz/src/firewall/platform/rule.rs', 'the PointZ firewall rule'],
    ['plugins/update-manager/src/cleanup/platform/linux/switches/mint.rs', 'the kernel cleanup switch'],
    ['plugins/update-manager/src/cleanup/platform/linux/switches/unattended.rs', 'the kernel cleanup switch'],
    ['plugins/update-manager/src/updates/platform/linux/mint.rs', 'the update hours'],
    ['plugins/update-manager/src/updates/platform/linux/skips.rs', 'the skipped updates'],
]);

function rootOf(file) {
    const absolute = path.resolve(file);
    const relative = added.repoPath(file);
    return absolute.split(path.sep).join('/').endsWith(relative) ? absolute.slice(0, absolute.length - relative.length) : null;
}

function rustUnder(folder) {
    let entries;
    try {
        entries = fs.readdirSync(folder, { withFileTypes: true });
    } catch {
        return [];
    }
    return entries.flatMap(entry => {
        const at = path.join(folder, entry.name);
        if (entry.isDirectory()) return entry.name === 'target' ? [] : rustUnder(at);
        return entry.name.endsWith('.rs') ? [at] : [];
    });
}

function crateFolder(relative) {
    return /^((?:apps|libs|plugins)\/[^/]+)\/src\//.exec(relative)?.[1] ?? null;
}

function crates(root, relative) {
    const own = crateFolder(relative);
    if (!own) return [];
    if (!own.startsWith('libs/')) return [own];
    const users = ['apps', 'plugins'].flatMap(group => {
        try {
            return fs.readdirSync(path.join(root, group)).map(name => `${group}/${name}`);
        } catch {
            return [];
        }
    });
    return [own, ...users];
}

function parts(file, content) {
    const { skeleton, strings } = serde.lexRust(content);
    const spans = serde.testSpans(skeleton);
    return {
        code: serde.blankSpans(skeleton, spans),
        tests: spans.map(([start, end]) => skeleton.slice(start, end)).join('\n'),
        strings: strings.filter(string => !spans.some(([start, end]) => string.start >= start && string.start < end)),
    };
}

function sources(root, folders, wanted) {
    return folders.flatMap(folder => rustUnder(path.join(root, folder, 'src'))).flatMap(file => {
        const text = fs.readFileSync(file, 'utf8');
        return wanted.test(text) && !serde.isTestFile(file) ? [{ file, text }] : [];
    });
}

function names(text, trigger) {
    return new RegExp(`\\bTrigger\\s*::\\s*${trigger}\\b`).test(text);
}

function moduleParts(relative) {
    return relative.replace(/^.*?\/src\//, '').replace(/\.rs$/, '').split('/').filter(part => !PLAIN_PARTS.has(part));
}

function moduleOf(file) {
    const stem = path.basename(file, '.rs');
    return stem === 'mod' ? path.basename(path.dirname(file)) : stem;
}

function followed(root, relative) {
    const about = moduleParts(relative);
    return sources(root, crates(root, relative), /\bHeal\s+for\b/).some(({ file, text }) => {
        const { code } = parts(file, text);
        return FOLLOWED.every(trigger => names(code, trigger)) && about.some(part => new RegExp(`\\b${part}\\b`).test(code));
    });
}

function placeFindings(file, relative, own, add) {
    if (BY_HAND.has(relative)) return;
    const root = rootOf(file);
    const crate = crateFolder(relative);
    if (!root || !crate) return;
    for (const string of own.strings) {
        const script = string.value.includes('\n');
        const place = PLACE.exec(string.value);
        if (!place || (!script && place.index > 0) || (!script && /\s/.test(string.value.trim()) && !NEEDS_ROOT.test(place[1]))) continue;
        if (!NEEDS_ROOT.test(place[1]) && !RUNS_AS_ROOT.test(own.code) && sources(root, [crate], RUNS_AS_ROOT).length === 0) continue;
        if (followed(root, relative)) return;
        add(string.start, `place:${place[1]}`, `"${place[1]}" is changed as root, and no heal of this crate keeps it as a setting says`);
        return;
    }
}

function healFindings(file, relative, own, add) {
    const impls = [...own.code.matchAll(HEAL_IMPL)];
    if (impls.length === 0 || !names(own.code, 'SettingsChanged')) return;
    const [match] = impls;
    const name = match[1].split('::').pop();
    if (!names(own.code, 'Startup')) add(match.index, `startup:${name}`, `${name} follows a changed setting but not a start, so a fresh PC keeps the old state until the setting moves`);
    if (!SETTING.test(own.code)) add(match.index, `setting:${name}`, `${name} runs when a setting changes but reads no setting`);
    for (const trigger of FOLLOWED) {
        if (!names(own.tests, trigger)) add(match.index, `test:${trigger}:${name}`, `no test of this file runs ${name} for Trigger::${trigger}`);
    }
    const root = rootOf(file);
    const crate = crateFolder(relative);
    if (!root || !crate) return;
    const callers = sources(root, [crate], /\bTrigger\s*::/).filter(other => path.resolve(other.file) !== path.resolve(file)).map(other => parts(other.file, other.text).code);
    for (const trigger of FOLLOWED) {
        const call = new RegExp(`\\b${moduleOf(file)}\\s*::\\s*\\w+\\s*\\([^;]*\\bTrigger\\s*::\\s*${trigger}\\b`);
        if (!callers.some(code => call.test(code))) add(match.index, `run:${trigger}:${name}`, `nothing calls ${moduleOf(file)}::..(Trigger::${trigger}), so ${name} never runs for it`);
    }
}

function scan(file, content) {
    if (serde.isTestFile(file)) return [];
    const relative = added.repoPath(file);
    const own = parts(file, content);
    const found = [];
    const add = (index, key, text) => found.push({ key, line: added.lineAt(content, index), text });
    placeFindings(file, relative, own, add);
    healFindings(file, relative, own, add);
    return found;
}

function newViolations(file, _baseline, content) {
    return added.treeViolations(file, content, scan);
}

module.exports = { newViolations, formatViolations: added.formatViolations, BY_HAND };
