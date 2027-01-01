'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const lists = require('../bin/settings-lists.cjs');

const HOOK = path.join(__dirname, '..', 'bin', 'check-qol-arch-code.cjs');
const QAC = path.join(__dirname, '..', 'scripts', 'qac.mjs');
const FIXTURES = path.join(__dirname, 'fixtures', 'settings-lists');
const MESSAGE = /^Settings page mixes a list with other rows in /;
const HEAD = 'use qol_gpui::settings_panel::SettingsRow;\n';
const MIXED = `${HEAD}fn page(s: &S) -> Vec<Row> {
    let mut rows = vec![Row::new("On", "d", Some(A::Flip)).toggle(s.on)];
    for item in &s.items {
        rows.push(Row::new(item.name.clone(), "d", None));
    }
    rows
}
`;

const ROOT = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'qac-lists-')), 'qol-monorepo');
let made = 0;

function write(relative, content) {
    const file = path.join(ROOT, ...relative.split('/'));
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
    return file;
}

function crate(files, parent = 'plugins') {
    const dir = `${parent}/demo-${made++}`;
    write(`${dir}/Cargo.toml`, `[package]\nname = "demo-${made}"\n`);
    return Object.entries(files).map(([relative, content]) => write(`${dir}/${relative}`, content));
}

function fixture(name) {
    return fs.readFileSync(path.join(FIXTURES, name), 'utf8');
}

function functionsNamed(content, prefix) {
    return [...content.matchAll(new RegExp(`^fn (${prefix}\\w+)`, 'gm'))].map(found => found[1]);
}

function flagged(files) {
    return crate(files).flatMap(file => lists.findings(file));
}

write('Cargo.toml', '[workspace]\nmembers = ["apps/*", "plugins/*"]\n');
write('apps/tray/Cargo.toml', '[package]\nname = "qol-tray"\n');

test('every page that mixes a list with a state row or a second list is found', () => {
    const content = fixture('failing.rs');
    const names = flagged({ 'src/page.rs': content }).map(finding => /, (\w+) (?:fills|puts)/.exec(finding.message)[1]);
    assert.deepEqual([...names].sort(), functionsNamed(content, 'fails_').sort());
});

test('a list with commands and passing notices, and a page with no list, pass', () => {
    assert.ok(functionsNamed(fixture('passing.rs'), 'passes_').length > 20);
    assert.deepEqual(flagged({ 'src/page.rs': fixture('passing.rs') }), []);
});

test('the finding names the line, the list and what to write', () => {
    const [finding] = flagged({ 'src/page.rs': MIXED });
    assert.equal(finding.rule, 'page-list');
    assert.equal(finding.line, 3);
    assert.match(finding.message, /^Settings page mixes a list with other rows in page\.rs: on line 3, page puts a row that shows a value or a setting on the page that lists "items"\./);
    assert.match(finding.message, /\[qol-gpui-theme\] move the list to its own page/);
});

test('two lists on one page are reported on the line of the second', () => {
    const content = MIXED.replace('    rows\n', '    for other in &s.others {\n        rows.push(Row::new(other.name.clone(), "d", None));\n    }\n    rows\n');
    const [finding] = flagged({ 'src/page.rs': content });
    assert.equal(finding.line, 7);
    assert.match(finding.message, /on line 7, page fills one page from two lists, "items" and "others"\./);
});

test('a list and a switch in two files of one crate are one page, reported where the page is put together', () => {
    const page = `${HEAD}fn page(s: &S) -> Vec<Row> {\n    let mut rows = vec![Row::new("On", "d", None).toggle(s.on)];\n    rows.extend(lines::listed(s));\n    rows\n}\n`;
    const lines = `${HEAD}pub fn listed(s: &S) -> Vec<Row> {\n    s.items.iter().map(|item| Row::new(item.name.clone(), "d", None)).collect()\n}\n`;
    const files = crate({ 'src/page.rs': page, 'src/lines.rs': lines });
    assert.deepEqual(files.map(file => lists.findings(file).length), [1, 0]);
});

test('test code, a crate without settings pages and files outside a crate source are not judged', () => {
    assert.deepEqual(flagged({ 'src/page.rs': `#[cfg(test)]\nmod tests {\n${MIXED}\n}\n` }), []);
    assert.deepEqual(flagged({ 'src/tests/page.rs': MIXED }), []);
    assert.deepEqual(flagged({ 'src/page.rs': MIXED.replace(HEAD, '') }), []);
    assert.deepEqual(flagged({ 'examples/page.rs': MIXED }), []);
    assert.deepEqual(flagged({ 'src/page.txt': MIXED }), []);
});

test('a folder named src above the repository does not hide a crate', () => {
    const [file] = crate({ 'src/page.rs': MIXED }, 'src/nested');
    assert.equal(lists.findings(file).length, 1);
});

test('lint: the page is reported with or without a base, beside other findings in the file', () => {
    const { lintFile } = require(HOOK);
    const content = `${MIXED}\nfn bare(kit: &Kit) -> AnyElement {\n    SettingsRow::setting("x", kit).into_any_element()\n}\n`;
    const file = write('apps/tray/src/settings_surface/mixed.rs', content);
    for (const baseline of [null, content, '']) {
        const messages = lintFile(file, content, baseline);
        assert.equal(messages.filter(message => MESSAGE.test(message)).length, 1, String(baseline));
    }
    assert.ok(lintFile(file, content, null).some(message => !MESSAGE.test(message)));
});

test('hook: an edit is not judged, because the page spans files the edit does not hold', () => {
    const [file] = crate({ 'src/page.rs': MIXED });
    const result = spawnSync('node', [HOOK], {
        input: JSON.stringify({ tool_name: 'Write', tool_input: { file_path: file, content: MIXED }, cwd: ROOT }),
        encoding: 'utf8',
    });
    assert.doesNotMatch(result.stderr, MESSAGE);
});

test('qac lint exits 1 on a mixed page and names it', () => {
    const [file] = crate({ 'src/page.rs': MIXED });
    spawnSync('git', ['init', '-q'], { cwd: ROOT });
    const result = spawnSync('node', [QAC, 'lint', `--cwd=${ROOT}`, file], { encoding: 'utf8', env: { ...process.env, XDG_RUNTIME_DIR: path.dirname(ROOT) } });
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stdout, /Settings page mixes a list with other rows/);
});
