'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const HOOK = path.join(__dirname, '..', 'bin', 'qol-cicd-context.cjs');
const {
    stripFrontmatter,
    CICD_TOPIC_PATTERN,
    QOL_WORKSPACE_PATTERN,
} = require('../bin/qol-cicd-context.cjs');

function run(payload, env = {}) {
    const r = spawnSync('node', [HOOK], {
        input: JSON.stringify(payload),
        encoding: 'utf8',
        env: { ...process.env, ...env },
    });
    return { exitCode: r.status, stdout: r.stdout, stderr: r.stderr };
}

test('CICD_TOPIC_PATTERN matches CI/workflow/hook prose', () => {
    assert.ok(CICD_TOPIC_PATTERN.test('how do I set up CI for this repo'));
    assert.ok(CICD_TOPIC_PATTERN.test('add a pre-push hook'));
    assert.ok(CICD_TOPIC_PATTERN.test('the workflow keeps failing'));
    assert.ok(CICD_TOPIC_PATTERN.test('should we use lefthook or cargo-husky'));
    assert.ok(CICD_TOPIC_PATTERN.test('cargo fmt failed in CI'));
    assert.ok(CICD_TOPIC_PATTERN.test('qol-cicd reusable workflow'));
});

test('CICD_TOPIC_PATTERN ignores unrelated prose', () => {
    assert.ok(!CICD_TOPIC_PATTERN.test('refactor the picker layout'));
    assert.ok(!CICD_TOPIC_PATTERN.test('the popup ghost is misaligned'));
    assert.ok(!CICD_TOPIC_PATTERN.test('what is the focused monitor'));
});

test('QOL_WORKSPACE_PATTERN scopes to qol repository paths', () => {
    assert.ok(QOL_WORKSPACE_PATTERN.test('/Users/x/repos/private/qol-tools/plugin-alt-tab'));
    assert.ok(QOL_WORKSPACE_PATTERN.test('/media/x/Git/qol-monorepo'));
    assert.ok(QOL_WORKSPACE_PATTERN.test('/media/x/Git/qol-skills/plugins/qol-workflow'));
    assert.ok(QOL_WORKSPACE_PATTERN.test('C:\\Git\\plugin-launcher'));
    assert.ok(!QOL_WORKSPACE_PATTERN.test('/Users/x/repos/my-qol-project'));
    assert.ok(!QOL_WORKSPACE_PATTERN.test('/Users/x/other-project'));
});

test('stripFrontmatter peels the YAML header', () => {
    const body = stripFrontmatter('---\nname: x\n---\nhello world\n');
    assert.equal(body.trim(), 'hello world');
});

test('stripFrontmatter returns empty when no frontmatter', () => {
    assert.equal(stripFrontmatter('plain markdown'), '');
});

test('injects context for matching prompt in the monorepo cwd', () => {
    const r = run({
        hook_event_name: 'UserPromptSubmit',
        prompt: 'why did the CI workflow fail with rustfmt',
        cwd: '/media/x/Git/qol-monorepo',
    });
    assert.equal(r.exitCode, 0);
    const parsed = JSON.parse(r.stdout);
    assert.equal(parsed.hookSpecificOutput.hookEventName, 'UserPromptSubmit');
    const context = parsed.hookSpecificOutput.additionalContext;
    assert.match(context, /qol-\* or plugin-\* repository path/);
    assert.doesNotMatch(context, /territory in qol-tools/);
    assert.match(context, /qol-project:qol-cicd/);
    assert.match(context, /qol-project:qol-arch-cicd/);
    assert.match(context, /qol-monorepo product workflows/);
    assert.doesNotMatch(context, /qol-cicd\/\.github\/workflows/);
});

test('injects repository-local guidance for a qol-skills CI prompt', () => {
    const r = run({
        hook_event_name: 'UserPromptSubmit',
        prompt: 'update the manifest sync CI workflow',
        cwd: '/media/x/Git/qol-skills',
    });
    assert.equal(r.exitCode, 0);
    const context = JSON.parse(r.stdout).hookSpecificOutput.additionalContext;
    assert.match(context, /qol-skills automation/);
    assert.match(context, /qol-skills, inspect its own \.github workflows/);
    assert.doesNotMatch(context, /qol-cicd\/\.github\/workflows/);
});

test('silent when prompt matches but cwd is outside qol/plugin repository paths', () => {
    const r = run({
        hook_event_name: 'UserPromptSubmit',
        prompt: 'add a pre-push hook',
        cwd: '/Users/x/other-project',
    }, { PWD: '/Users/x/other-project' });
    assert.equal(r.exitCode, 0);
    assert.equal(r.stdout.trim(), '');
});

test('silent when cwd is a qol repository but prompt is off-topic', () => {
    const r = run({
        hook_event_name: 'UserPromptSubmit',
        prompt: 'fix the ghost popup placement',
        cwd: '/media/x/Git/qol-monorepo',
    });
    assert.equal(r.exitCode, 0);
    assert.equal(r.stdout.trim(), '');
});

test('silent for non-UserPromptSubmit event', () => {
    const r = run({
        hook_event_name: 'PreToolUse',
        prompt: 'CI workflow',
        cwd: '/Users/x/repos/private/qol-tools/plugin-alt-tab',
    });
    assert.equal(r.exitCode, 0);
    assert.equal(r.stdout.trim(), '');
});

test('silent for empty stdin', () => {
    const r = spawnSync('node', [HOOK], { input: '', encoding: 'utf8' });
    assert.equal(r.status, 0);
    assert.equal(r.stdout.trim(), '');
});

test('silent for non-JSON stdin', () => {
    const r = spawnSync('node', [HOOK], { input: 'not json', encoding: 'utf8' });
    assert.equal(r.status, 0);
    assert.equal(r.stdout.trim(), '');
});

const attachment = (...texts) => ({ type: 'attachment', attachment: { type: 'hook_additional_context', content: texts } });
const compaction = { type: 'user', isCompactSummary: true, message: { role: 'user', content: 'summary' } };
const plain = { type: 'user', message: { role: 'user', content: 'look at CI' } };

function records(t) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cicd-said-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    return (name, entries) => {
        const file = path.join(dir, name);
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, entries.map((entry) => JSON.stringify(entry)).join('\n'));
        return file;
    };
}

function said(prompt, payload = {}) {
    const r = run({ hook_event_name: 'UserPromptSubmit', prompt, cwd: '/x/qol-skills', ...payload });
    assert.equal(r.exitCode, 0);
    return r.stdout ? JSON.parse(r.stdout).hookSpecificOutput.additionalContext : '';
}

test('the text is said once per context', (t) => {
    const write = records(t);
    const first = said('fix CI', { transcript_path: write('first.jsonl', [plain]) });
    assert.match(first, /^REMINDER from qol-cicd-context hook/);
    assert.equal(said('fix CI', { transcript_path: write('second.jsonl', [attachment(first), plain]) }), '');
    assert.equal(said('fix CI', { transcript_path: write('compacted.jsonl', [attachment(first), compaction]) }), first);
    const quoted = { type: 'user', message: { role: 'user', content: [{ type: 'tool_result', content: first }] } };
    assert.equal(said('fix CI', { transcript_path: write('quoted.jsonl', [quoted]) }), first);
    const transcript_path = write('s1.jsonl', [attachment(first)]);
    write(path.join('s1', 'subagents', 'agent-a1.jsonl'), [plain]);
    assert.equal(said('fix CI', { transcript_path }), '');
    assert.equal(said('fix CI', { transcript_path, agent_id: 'a1' }), first);
});

const paths = [
    'read /home/x/Git/qol-skills/plugins/qol-workflow/bin/a.cjs',
    'edit plugins/qol-workflow/skills/commit/SKILL.md',
    'open C:\\Git\\qol-workflow\\README.md',
    'see (/tmp/qol-workflow/x).',
    'the link https://github.com/qol-tools/qol-workflow is dead',
];

for (const prompt of paths) {
    test(`a path does not count as a topic: ${prompt}`, () => {
        assert.equal(said(prompt), '');
    });
}

const topics = [
    'the CI/CD setup',
    'is CI/CD, broken?',
    'edit .github/workflows/tests.yml',
    'look at /home/x/Git/qol-skills/.github/workflows/tests.yml',
    'the CI is red in plugins/qol-workflow/bin',
    'rename the workflow in ./scripts',
];

for (const prompt of topics) {
    test(`a topic still counts: ${prompt}`, () => {
        assert.match(said(prompt), /^REMINDER from qol-cicd-context hook/);
    });
}
