'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const HOOK = path.join(__dirname, '..', 'bin', 'check-qol-plugin-contract.cjs');

const SCHEMA = `use std::collections::HashMap;
use serde::Deserialize;

#[derive(Deserialize)]
pub struct PluginManifest {
    pub plugin: PluginInfo,
    #[serde(default)]
    pub runtime: Option<RuntimeConfig>,
    #[serde(default)]
    pub daemon: Option<DaemonConfig>,
    #[serde(default, rename = "action")]
    pub actions: HashMap<String, ActionDecl>,
    #[serde(default)]
    pub capabilities: Capabilities,
    #[serde(default)]
    pub shortcuts: Vec<ShortcutDeclaration>,
    #[serde(default)]
    pub menu: Menu,
    #[serde(default)]
    pub config: ConfigDeclarations,
    #[serde(default)]
    pub dependencies: Dependencies,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PluginInfo {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub icon: Option<String>,
    #[serde(default)]
    pub platforms: Option<Vec<String>>,
    #[serde(default)]
    pub legacy_note: Option<String>,
}

#[derive(Deserialize)]
pub struct RuntimeConfig {
    pub command: String,
}

#[derive(Deserialize)]
pub struct DaemonConfig {
    #[serde(default)]
    pub enabled: bool,
    pub command: String,
    #[serde(default)]
    pub socket: Option<String>,
}

#[derive(Deserialize)]
pub struct ActionDecl {
    pub label: String,
    #[serde(default)]
    pub verb: Option<DeclaredVerb>,
    #[serde(default)]
    pub thing: Option<String>,
    #[serde(default)]
    pub kind: ActionType,
    #[serde(default)]
    pub args: Option<Vec<String>>,
    #[serde(default)]
    pub config_key: Option<String>,
    #[serde(default)]
    pub hotkey: Option<bool>,
    #[serde(default)]
    pub continuous: bool,
    #[serde(default)]
    pub while_held: bool,
    #[serde(default)]
    pub platforms: Option<Vec<String>>,
    #[serde(default)]
    pub switch: Option<SwitchDeclaration>,
    #[serde(default)]
    pub picture: Option<String>,
}

#[derive(Deserialize)]
#[serde(untagged)]
pub enum DeclaredVerb {
    Listed(Verb),
    Unlisted(String),
}

#[derive(Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Verb {
    Open,
    Toggle,
}

#[derive(Deserialize)]
pub struct SwitchDeclaration {
    pub on: String,
    pub off: String,
    #[serde(default)]
    pub query: Option<String>,
    #[serde(default)]
    pub value: Option<String>,
}

#[derive(Deserialize, Default, Clone, Copy, PartialEq)]
pub enum ActionType {
    #[default]
    #[serde(rename = "run")]
    Run,
    #[serde(rename = "settings")]
    Settings,
    #[serde(rename = "toggle-config")]
    ToggleConfig,
}

#[derive(Deserialize, Default)]
pub struct Capabilities {
    #[serde(default)]
    pub gpui: bool,
    #[serde(default)]
    pub doctor: bool,
    #[serde(flatten)]
    pub extras: HashMap<String, toml::Value>,
}

#[derive(Deserialize)]
pub struct ShortcutDeclaration {
    pub id: String,
    pub name: String,
    #[serde(default = "default_shortcut_action")]
    pub action: String,
    #[serde(default)]
    pub export_to_launcher: bool,
}

#[derive(Deserialize, Default)]
pub struct Menu {
    #[serde(default)]
    pub label: String,
    #[serde(default)]
    pub items: Vec<MenuItem>,
}

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "lowercase")]
pub enum MenuItem {
    Action { id: String, label: String },
    Checkbox { id: String, label: String, #[serde(default)] checked: bool },
}

#[derive(Deserialize, Default)]
pub struct ConfigDeclarations {
    #[serde(default)]
    pub scope: HashMap<String, ConfigScope>,
}

#[derive(Deserialize, Clone, Copy)]
#[serde(rename_all = "lowercase")]
pub enum ConfigScope {
    Core,
    Os,
    Device,
}

#[derive(Deserialize, Default)]
pub struct Dependencies {
    #[serde(default)]
    pub binaries: Vec<BinaryDependency>,
}

#[derive(Deserialize)]
pub struct BinaryDependency {
    pub name: String,
}
`;

const CONFIG_SCHEMA = `use indexmap::IndexMap;
use serde::Deserialize;

#[derive(Deserialize)]
pub struct ConfigSpecV1 {
    pub schema_version: u32,
    #[serde(default)]
    pub title: Option<String>,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub field: IndexMap<String, FieldSpec>,
    #[serde(default)]
    pub section: IndexMap<String, SectionSpec>,
}

#[derive(Deserialize)]
pub struct FieldSpec {
    #[serde(rename = "type")]
    pub kind: FieldKind,
    pub label: String,
    #[serde(default)]
    pub empty_message: Option<String>,
    #[serde(default)]
    pub config_key: Option<String>,
    #[serde(default)]
    pub default: Option<toml::Value>,
    #[serde(default)]
    pub query: Option<String>,
    #[serde(default)]
    pub active_query: Option<String>,
    #[serde(default)]
    pub action: Option<String>,
    #[serde(default)]
    pub active_action: Option<String>,
    #[serde(default)]
    pub active_value_from: Option<String>,
    #[serde(default)]
    pub section: Option<String>,
    #[serde(default)]
    pub platforms: Option<Vec<String>>,
    #[serde(default)]
    pub label_map: Option<IndexMap<String, String>>,
    #[serde(default)]
    pub tone_map: Option<IndexMap<String, String>>,
    #[serde(default)]
    pub hide_values: Option<Vec<String>>,
    #[serde(default)]
    pub min: Option<f64>,
    #[serde(default)]
    pub max: Option<f64>,
    #[serde(default)]
    pub variant: Option<String>,
    #[serde(default)]
    pub hidden: Option<bool>,
    #[serde(default)]
    pub options: Option<Vec<String>>,
    #[serde(default)]
    pub option_labels: IndexMap<String, String>,
    #[serde(default)]
    pub option_pictures: IndexMap<String, String>,
    #[serde(default)]
    pub lookup_picture: Option<String>,
    #[serde(default)]
    pub lead: Option<IndexMap<String, String>>,
}

impl FieldSpec {
    pub fn has_stored_value(&self) -> bool {
        self.kind.has_stored_value()
            && !(self.kind == FieldKind::Number && self.active_query.is_some())
    }
}

#[derive(Deserialize, Clone, Copy, PartialEq)]
#[serde(rename_all = "snake_case")]
pub enum FieldKind {
    Boolean,
    Number,
    String,
    Action,
    Status,
    QrCode,
    Select,
    List,
}

impl FieldKind {
    pub fn has_stored_value(self) -> bool {
        !matches!(self, Self::Action | Self::Status | Self::QrCode | Self::List)
    }
}

#[derive(Deserialize)]
pub struct SectionSpec {
    pub label: String,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub actions: Vec<String>,
    #[serde(default)]
    pub platforms: Option<Vec<String>>,
}

#[derive(Deserialize)]
pub struct RuntimeSpec {
    pub schema_version: u32,
    #[serde(default, rename = "action")]
    pub actions: IndexMap<String, ActionSpec>,
    #[serde(default, rename = "query")]
    pub queries: IndexMap<String, QuerySpec>,
}

#[derive(Deserialize)]
pub struct ActionSpec {
    pub description: String,
    #[serde(default)]
    pub input: Option<IndexMap<String, String>>,
}

#[derive(Deserialize)]
pub struct QuerySpec {
    pub description: String,
    #[serde(default)]
    pub poll_interval_ms: Option<u64>,
}
`;

const MARKS = `pub enum Mark {
    Qol,
    Gear,
}

impl Mark {
    pub fn name(self) -> &'static str {
        match self {
            Self::Qol => "qol",
            Self::Gear => "gear",
        }
    }

    pub fn from_name(name: &str) -> Option<Self> {
        [Self::Qol, Self::Gear].into_iter().find(|mark| mark.name() == name)
    }
}
`;

const TRAY = `fn honour(manifest: &PluginManifest, config: &ConfigSpecV1, runtime: &RuntimeSpec) {
    let plugin = &manifest.plugin;
    let _ = (&plugin.id, &plugin.name, &plugin.icon, &plugin.platforms, &manifest.runtime, &manifest.daemon, &manifest.shortcuts);
    let _ = (&manifest.capabilities.gpui, &manifest.capabilities.doctor, manifest.capabilities.extras.get("peer_trust"));
    let _ = (&manifest.menu.label, &manifest.menu.items, &manifest.config.scope, &manifest.dependencies.binaries);
    for action in manifest.actions.values() {
        let _ = (&action.label, &action.verb, &action.thing, &action.kind, &action.args, &action.config_key, &action.hotkey, &action.picture, &action.platforms);
        if let Some(switch) = &action.switch {
            let _ = (&switch.on, &switch.off, &switch.query, &switch.value);
        }
    }
    for item in &manifest.menu.items {
        match item {
            MenuItem::Action { id, label } => {}
            MenuItem::Checkbox { id, label, checked } => {}
        }
    }
    for shortcut in &manifest.shortcuts {
        let _ = (&shortcut.id, &shortcut.name, &shortcut.action, &shortcut.export_to_launcher);
    }
    if let Some(daemon) = &manifest.daemon {
        let _ = (daemon.enabled, &daemon.command, &daemon.socket);
    }
    if let Some(runtime) = &manifest.runtime {
        let _ = &runtime.command;
    }
    let _ = (&config.schema_version, &config.title, &config.description, &config.section);
    for field in config.field.values() {
        let _ = (&field.kind, &field.label, &field.empty_message, &field.config_key, &field.default, &field.query, &field.active_query, &field.action, &field.active_action, &field.active_value_from, &field.section, &field.platforms, &field.label_map, &field.tone_map, &field.hide_values, &field.min, &field.max, &field.variant, &field.hidden, &field.options, &field.option_labels, &field.option_pictures, &field.lookup_picture, &field.lead);
    }
    for section in config.section.values() {
        let _ = (&section.label, &section.description, &section.actions, &section.platforms);
    }
    let _ = (&runtime.schema_version, &runtime.actions, &runtime.queries);
    for action in runtime.actions.values() {
        let _ = (&action.description, &action.input);
    }
    for query in runtime.queries.values() {
        let _ = (&query.description, &query.poll_interval_ms);
    }
}
`;

const MANIFEST = `[plugin]
id = "qol-demo"
name = "Demo"
icon = "gear"

[runtime]
command = "qol-demo"

[action.run]
label = "Run"
verb = "run"
thing = "demo"
picture = "run"
args = ["run"]

[action.settings]
label = "Settings"
picture = "gear"
kind = "settings"
args = ["settings"]

[capabilities]
doctor = true

[menu]
label = "Demo"
items = []
`;

const CONFIG = `schema_version = 1
title = "Demo"
description = "Switch the demo on and watch its state."

[field.enabled]
type = "boolean"
label = "Enabled"
config_key = "general.enabled"
default = true

[field.state]
type = "status"
label = "State"
query = "status"
hide_values = ["ok"]
`;

const RUNTIME = `schema_version = 1

[query.status]
description = "Current state"
`;

const SOURCE = `use serde::Deserialize;

#[derive(Deserialize)]
struct Config {
    general: General,
}

#[derive(Deserialize)]
struct General {
    enabled: bool,
}

fn main() {
    let config: Config = load();
    if config.general.enabled {}
    match std::env::args().nth(1).as_deref() {
        Some("run") | Some("settings") | Some("status") => {}
        _ => {}
    }
    app().doctor_checks(checks());
}
`;

const CARGO = `[package]
name = "qol-demo"
version = "0.1.0"
edition = "2021"

[dependencies]
serde = "1"
`;

const FILES = {
    'Cargo.toml': '[workspace]\nmembers = ["plugins/*"]\n',
    'libs/plugin-api/Cargo.toml': '[package]\nname = "qol-plugin-api"\n',
    'libs/plugin-api/src/lib.rs': SCHEMA,
    'libs/config/src/lib.rs': CONFIG_SCHEMA,
    'libs/theme/src/marks.rs': MARKS,
    'apps/tray/src/main.rs': TRAY,
    'plugins/demo/Cargo.toml': CARGO,
    'plugins/demo/plugin.toml': MANIFEST,
    'plugins/demo/qol-config.toml': CONFIG,
    'plugins/demo/qol-runtime.toml': RUNTIME,
    'plugins/demo/src/main.rs': SOURCE,
};

function git(root, args) {
    const result = spawnSync('git', ['-C', root, '-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args], { encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
}

function fixture(overrides = {}, { commit = false, outside = false } = {}) {
    const base = fs.mkdtempSync(path.join(os.tmpdir(), outside ? 'contract-' : 'qol-contract-'));
    const root = path.join(base, outside ? 'monorepo' : 'qol-monorepo');
    for (const [rel, content] of Object.entries({ ...FILES, ...overrides })) {
        if (content === null) continue;
        const file = path.join(root, rel);
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, content);
    }
    git(root, ['init', '-q']);
    if (commit) {
        git(root, ['add', '-A']);
        git(root, ['commit', '-q', '-m', 'fixture']);
    }
    const temp = path.join(base, 'tmp');
    fs.mkdirSync(temp);
    return { root, temp, file: rel => path.join(root, rel) };
}

function hook(repo, payload) {
    const env = { ...process.env, TMPDIR: repo.temp, TEMP: repo.temp, TMP: repo.temp };
    const result = spawnSync(process.execPath, [HOOK], { input: JSON.stringify(payload), encoding: 'utf8', env });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout;
}

function write(repo, rel, content) {
    return hook(repo, { tool_name: 'Write', tool_input: { file_path: repo.file(rel), content } });
}

function edit(repo, rel, oldString, newString) {
    return hook(repo, { tool_name: 'Edit', tool_input: { file_path: repo.file(rel), old_string: oldString, new_string: newString } });
}

function denial(stdout) {
    assert.notEqual(stdout, '', 'expected a denial');
    const output = JSON.parse(stdout).hookSpecificOutput;
    assert.equal(output.permissionDecision, 'deny');
    assert.match(output.permissionDecisionReason, /\[qol-plugin-contract\]/);
    assert.match(output.permissionDecisionReason, /Contracts are honoured to the letter/);
    return output.permissionDecisionReason;
}

function allowed(stdout) {
    assert.equal(stdout, '');
}

test('a new contract the code honours passes', () => {
    for (const [name, content] of [['plugin.toml', MANIFEST], ['qol-config.toml', CONFIG], ['qol-runtime.toml', RUNTIME]]) {
        const repo = fixture({ [`plugins/demo/${name}`]: null });
        allowed(write(repo, `plugins/demo/${name}`, content));
    }
});

test('an unknown key that serde drops is denied with its line', () => {
    const repo = fixture();
    const reason = denial(write(repo, 'plugins/demo/plugin.toml', MANIFEST.replace('[runtime]\ncommand = "qol-demo"\n', '[runtime]\ncommand = "qol-demo"\ntimeout = 5\n')));
    assert.match(reason, /plugin\.toml:8 Key is not part of the contract: runtime\.timeout is not a field of RuntimeConfig, so serde drops it/);
});

test('an unknown key under deny_unknown_fields says the file is refused', () => {
    const repo = fixture();
    const reason = denial(write(repo, 'plugins/demo/plugin.toml', MANIFEST.replace('icon = "gear"\n', 'icon = "gear"\ncolour = "red"\n')));
    assert.match(reason, /plugin\.colour is not a field of PluginInfo, so the tray refuses the whole file/);
});

test('a value of the wrong type is denied', () => {
    const repo = fixture();
    const reason = denial(write(repo, 'plugins/demo/plugin.toml', MANIFEST.replace('doctor = true', 'doctor = "yes"')));
    assert.match(reason, /capabilities\.doctor must be true or false, not the string "yes"/);
});

test('a missing required key is denied', () => {
    const repo = fixture();
    const reason = denial(write(repo, 'plugins/demo/plugin.toml', MANIFEST.replace('name = "Demo"\n', '')));
    assert.match(reason, /plugin\.name is required by PluginInfo/);
});

test('a name outside the enum is denied', () => {
    const repo = fixture();
    const reason = denial(write(repo, 'plugins/demo/plugin.toml', MANIFEST.replace('kind = "settings"', 'kind = "panel"')));
    assert.match(reason, /action\.settings\.kind = "panel" is not one of run, settings, toggle-config/);
});

test('a key the struct accepts but no code reads is denied', () => {
    const repo = fixture();
    const reason = denial(write(repo, 'plugins/demo/plugin.toml', MANIFEST.replace('icon = "gear"\n', 'icon = "gear"\nlegacy_note = "old"\n')));
    assert.match(reason, /Key is accepted but nothing reads it: plugin\.legacy_note sets PluginInfo\.legacy_note/);
});

test('a key swallowed by a flattened map passes only when the code looks it up', () => {
    const repo = fixture();
    allowed(write(repo, 'plugins/demo/plugin.toml', MANIFEST.replace('doctor = true', 'doctor = true\npeer_trust = "pointz-v1"')));
    const reason = denial(write(repo, 'plugins/demo/plugin.toml', MANIFEST.replace('doctor = true', 'doctor = true\nwidgets = true')));
    assert.match(reason, /capabilities\.widgets is not a field of Capabilities; it lands in Capabilities\.extras, and no code looks up "widgets" there/);
});

test('a TOML syntax error is denied', () => {
    const repo = fixture();
    const reason = denial(write(repo, 'plugins/demo/plugin.toml', MANIFEST.replace('[menu]', '[menu')));
    assert.match(reason, /Contract does not parse/);
});

test('an action whose token the plugin never mentions is denied', () => {
    const repo = fixture();
    const reason = denial(write(repo, 'plugins/demo/plugin.toml', `${MANIFEST}\n[action.export]\nlabel = "Export"\n`));
    assert.match(reason, /\[action\.export\] reaches the plugin as "export" through `qol-demo export`/);
});

test('an action token built from two literals counts as handled', () => {
    const repo = fixture({ 'plugins/demo/src/main.rs': SOURCE.replace('Some("status")', 'Some("status") | Some("touchpad") | Some("_on")') });
    allowed(write(repo, 'plugins/demo/plugin.toml', `${MANIFEST}\n[action.touchpad_on]\nlabel = "Touchpad on"\nverb = "open"\nthing = "touchpad"\npicture = "trackpad"\nargs = ["touchpad_on"]\n`));
});

test('an action with no daemon socket and no runtime command is denied', () => {
    const repo = fixture();
    const manifest = MANIFEST.replace('[runtime]\ncommand = "qol-demo"\n', '');
    const reason = denial(write(repo, 'plugins/demo/plugin.toml', manifest));
    assert.match(reason, /\[action\.run\] has no enabled \[daemon\] socket and no \[runtime\] command/);
});

test('a daemon sharing the runtime binary receives the action id, not the args', () => {
    const repo = fixture();
    const daemon = '[daemon]\nenabled = true\ncommand = "qol-demo"\nsocket = "/tmp/qol-demo.sock"\n';
    const reason = denial(write(repo, 'plugins/demo/plugin.toml', `${MANIFEST}\n${daemon}\n[action.flip]\nlabel = "Flip"\npicture = "sticky"\nargs = ["run"]\n`));
    assert.match(reason, /\[action\.flip\] reaches the plugin as "flip" through the daemon socket, but/);
});

test('a hosted settings action needs no dispatch token', () => {
    const repo = fixture({
        'plugins/demo/src/main.rs': SOURCE.replace(' | Some("settings")', ''),
        'plugins/demo/plugin.toml': MANIFEST.replace(/\[action\.settings\][\s\S]*?\n\n/, ''),
    });
    allowed(write(repo, 'plugins/demo/plugin.toml', MANIFEST));
});

test('a shortcut to an undeclared action and a duplicate shortcut id are denied', () => {
    const repo = fixture();
    const shortcuts = '[[shortcuts]]\nid = "go"\nname = "Go"\naction = "run"\n\n[[shortcuts]]\nid = "go"\nname = "Again"\n';
    const reason = denial(write(repo, 'plugins/demo/plugin.toml', `${MANIFEST}\n${shortcuts}`));
    assert.match(reason, /\[\[shortcuts\]\] go runs action "open", which plugin\.toml does not declare/);
    assert.match(reason, /\[\[shortcuts\]\] id "go" appears more than once/);
});

test('only the open action keeps a hand-written launcher entry', () => {
    const repo = fixture();
    const shortcut = (action, extra = '') => `\n[[shortcuts]]\nid = "${action}"\nname = "Go"\naction = "${action}"\n${extra}`;
    const reason = denial(write(repo, 'plugins/demo/plugin.toml', MANIFEST + shortcut('run')));
    assert.match(reason, /Launcher entry is written by hand: \[\[shortcuts\]\] run puts \[action\.run\] in the launcher by hand/);
    assert.match(denial(write(repo, 'plugins/demo/plugin.toml', MANIFEST + shortcut('settings'))), /\[\[shortcuts\]\] settings puts \[action\.settings\]/);
    allowed(write(repo, 'plugins/demo/plugin.toml', MANIFEST + shortcut('run', 'export_to_launcher = false\n')));
    const opens = MANIFEST.replace('[action.run]', '[action.open]');
    const source = SOURCE.replace('Some("run")', 'Some("run") | Some("open")');
    allowed(write(fixture({ 'plugins/demo/src/main.rs': source }), 'plugins/demo/plugin.toml', opens + shortcut('open')));
});

test('a command the plugin does not build is denied', () => {
    const repo = fixture();
    const reason = denial(write(repo, 'plugins/demo/plugin.toml', MANIFEST.replace('command = "qol-demo"', 'command = "qol-dmeo"')));
    assert.match(reason, /\[runtime\] command = "qol-dmeo", but plugins\/demo\/Cargo\.toml builds qol-demo/);
});

test('an icon that names no mark is denied', () => {
    const repo = fixture();
    const reason = denial(write(repo, 'plugins/demo/plugin.toml', MANIFEST.replace('icon = "gear"', 'icon = "cog"')));
    assert.match(reason, /\[plugin\] icon = "cog" is not a qol_theme mark name/);
});

test('the doctor capability must match registered checks both ways', () => {
    const repo = fixture({
        'plugins/demo/src/main.rs': SOURCE.replace('    app().doctor_checks(checks());\n', ''),
        'plugins/demo/plugin.toml': MANIFEST.replace('doctor = true', 'doctor = false'),
    });
    assert.match(denial(write(repo, 'plugins/demo/plugin.toml', MANIFEST)), /doctor = true, but plugins\/demo\/src registers no doctor checks/);
    const wired = fixture();
    assert.match(denial(write(wired, 'plugins/demo/plugin.toml', MANIFEST.replace('doctor = true', 'doctor = false'))), /registers doctor checks, but \[capabilities\] doctor is not true/);
});

test('menu items are denied when actions exist, and checkboxes always', () => {
    const repo = fixture();
    const item = '{ type = "action", id = "run", label = "Run" }';
    assert.match(denial(write(repo, 'plugins/demo/plugin.toml', MANIFEST.replace('items = []', `items = [${item}]`))), /\[menu\] items holds 1 entry, but plugin\.toml declares \[action\.\*\]/);
    const legacy = MANIFEST.replace(/\[action\.run\][\s\S]*?\[capabilities\]/, '[capabilities]').replace('items = []', `items = [${item}, { type = "checkbox", id = "audio", label = "Audio" }]`);
    assert.match(denial(write(repo, 'plugins/demo/plugin.toml', legacy)), /\[menu\] checkbox "audio" is never shown/);
});

test('a config scope must name a stored key or a parent path of one', () => {
    const repo = fixture();
    allowed(write(repo, 'plugins/demo/plugin.toml', `${MANIFEST}\n[config.scope]\ngeneral = "device"\n`));
    allowed(write(repo, 'plugins/demo/plugin.toml', `${MANIFEST}\n[config.scope]\n"general.enabled" = "device"\n`));
    assert.match(denial(write(repo, 'plugins/demo/plugin.toml', `${MANIFEST}\n[config.scope]\nstate = "device"\n`)), /\[config\] scope\.state names no stored qol-config\.toml key or parent of one/);
    assert.match(denial(write(repo, 'plugins/demo/plugin.toml', `${MANIFEST}\n[config.scope]\n"general.missing" = "device"\n`)), /\[config\] scope\.general\.missing names no stored qol-config\.toml key/);
    assert.match(denial(write(repo, 'plugins/demo/plugin.toml', `${MANIFEST}\n[config.scope]\ntitle_bar = "os"\n`)), /\[config\] scope\.title_bar names no stored qol-config\.toml key/);
    const framed = fixture({ 'plugins/demo/qol-config.toml': `${CONFIG}\n[window]\ntitle_bar = true\n` });
    allowed(write(framed, 'plugins/demo/plugin.toml', `${MANIFEST}\n[config.scope]\ntitle_bar = "os"\n`));
});

test('a toggle-config action must name a stored field', () => {
    const repo = fixture();
    allowed(write(repo, 'plugins/demo/plugin.toml', `${MANIFEST}\n[action.flip]\nlabel = "Flip"\nverb = "toggle"\nthing = "demo"\npicture = "sticky"\nkind = "toggle-config"\nconfig_key = "general.enabled"\n`));
    assert.match(denial(write(repo, 'plugins/demo/plugin.toml', `${MANIFEST}\n[action.flip]\nlabel = "Flip"\npicture = "sticky"\nkind = "toggle-config"\nconfig_key = "state"\n`)), /toggles config_key "state", which no stored qol-config\.toml field declares/);
});

test('a stored setting no plugin struct reads is denied, while unstored kinds pass', () => {
    const repo = fixture();
    allowed(write(repo, 'plugins/demo/qol-config.toml', `${CONFIG}\n[field.code]\ntype = "qr_code"\nlabel = "Code"\n\n[field.level]\ntype = "number"\nlabel = "Level"\nactive_query = "status"\n`));
    const reason = denial(write(repo, 'plugins/demo/qol-config.toml', `${CONFIG}\n[field.volume]\ntype = "number"\nlabel = "Volume"\nconfig_key = "general.volume"\ndefault = 5\n`));
    assert.match(reason, /\[field\.volume\] stores "general\.volume", which matches no Deserialize struct field and no string/);
});

test('a setting bound to a field nothing reads is denied', () => {
    const repo = fixture({
        'plugins/demo/src/main.rs': SOURCE.replace('    if config.general.enabled {}\n', ''),
        'plugins/demo/qol-config.toml': CONFIG.replace(/\[field\.enabled\][\s\S]*?\n\n/, ''),
    });
    const reason = denial(write(repo, 'plugins/demo/qol-config.toml', CONFIG));
    assert.match(reason, /stores "general\.enabled", which binds to the field enabled, which no code outside tests reads/);
});

test('a section listing an undeclared action is denied', () => {
    const repo = fixture();
    const reason = denial(write(repo, 'plugins/demo/qol-config.toml', `${CONFIG}\n[section.main]\nlabel = "Main"\nactions = ["export"]\n`));
    assert.match(reason, /\[section\.main\] actions lists "export"/);
});

const SECTION_FIELDS = `
[field.volume]
type = "boolean"
label = "Volume"
config_key = "general.enabled"
section = "audio"

[field.balance]
type = "status"
label = "Balance"
query = "status"
hide_values = ["ok"]
section = "audio"
`;

test('sections with a sub header and a distinct lead row pass', () => {
    const repo = fixture();
    allowed(write(repo, 'plugins/demo/qol-config.toml', `${CONFIG.replace(/\[field\.enabled\][\s\S]*$/, '')}\n[section.audio]\nlabel = "Audio"\ndescription = "How the demo sounds."\n${SECTION_FIELDS}\n[section.solo]\nlabel = "Solo"\ndescription = "One row."\n\n[field.single]\ntype = "status"\nlabel = "Single row"\nquery = "status"\nhide_values = ["ok"]\nsection = "solo"\n`));
});

test('a section without a description is denied', () => {
    const repo = fixture();
    const reason = denial(write(repo, 'plugins/demo/qol-config.toml', `${CONFIG}\n[section.audio]\nlabel = "Audio"\n${SECTION_FIELDS}`));
    assert.match(reason, /Settings header has no sub header: \[section\.audio\] has no description/);
    const blank = denial(write(repo, 'plugins/demo/qol-config.toml', `${CONFIG}\n[section.audio]\nlabel = "Audio"\ndescription = "  "\n${SECTION_FIELDS}`));
    assert.match(blank, /\[section\.audio\] has no description/);
});

test('a section sharing the label of its only field is denied', () => {
    const repo = fixture();
    const only = '\n[section.audio]\nlabel = " Volume "\ndescription = "How loud."\n\n[field.volume]\ntype = "boolean"\nlabel = "volume"\nconfig_key = "general.enabled"\nsection = "audio"\n';
    const reason = denial(write(repo, 'plugins/demo/qol-config.toml', `${CONFIG}${only}`));
    assert.match(reason, /Settings header repeats its only row: \[section\.audio\] label " Volume " equals the label of its only field \[field\.volume\]/);
    allowed(write(repo, 'plugins/demo/qol-config.toml', `${CONFIG}${only}\n[field.balance]\ntype = "status"\nlabel = "Balance"\nquery = "status"\nhide_values = ["ok"]\nsection = "audio"\n`));
});

test('root fields need a top-level description', () => {
    const repo = fixture();
    const reason = denial(write(repo, 'plugins/demo/qol-config.toml', CONFIG.replace(/description = .*\n/, '')));
    assert.match(reason, /Settings header has no sub header: fields outside every section show under a General header/);
    denial(write(repo, 'plugins/demo/qol-config.toml', CONFIG.replace(/description = .*\n/, 'description = ""\n')));
    allowed(write(repo, 'plugins/demo/qol-config.toml', 'schema_version = 1\n\n[section.audio]\nlabel = "Audio"\ndescription = "How the demo sounds."\n' + SECTION_FIELDS));
});

const EMITTER = `
pub fn state() -> &'static str {
    "ok"
}
`;

const ADAPTER = `use serde::Deserialize;

#[derive(Deserialize)]
pub struct Audio {
    pub adapter: String,
}

pub fn read(audio: &Audio) -> String {
    audio.adapter.clone()
}
`;

const ADAPTER_FIELD = '\n[field.adapter]\ntype = "string"\nlabel = "Adapter"\nconfig_key = "adapter"\n';

function adapterRepo(file, extra = {}) {
    return fixture({ [`plugins/demo/src/${file}`]: ADAPTER, ...extra });
}

test('an action or shortcut named in title case is denied with its sentence case name', () => {
    const repo = fixture();
    const named = name => MANIFEST.replace('label = "Run"', `label = "${name}"`);
    const reason = denial(write(repo, 'plugins/demo/plugin.toml', named('Turn Main Light On')));
    assert.match(reason, /Name is not in sentence case: \[action\.run\] is named "Turn Main Light On" instead of "Turn main light on"/);
    denial(write(repo, 'plugins/demo/plugin.toml', named('turn on')));
    allowed(write(repo, 'plugins/demo/plugin.toml', named('Turn main light on')));
    const shortcut = name => `${MANIFEST}\n[[shortcuts]]\nid = "run"\nname = "${name}"\naction = "run"\nexport_to_launcher = false\n`;
    assert.match(denial(write(repo, 'plugins/demo/plugin.toml', shortcut('Lock Screen'))), /\[\[shortcuts\]\] run is named "Lock Screen" instead of "Lock screen"/);
    allowed(write(repo, 'plugins/demo/plugin.toml', shortcut('Lock screen')));
});

test('plugin names keep their capitals in an action name', () => {
    const repo = fixture({ 'plugins/other/plugin.toml': MANIFEST.replace('name = "Demo"', 'name = "Alt Tab"') });
    const named = name => MANIFEST.replace('label = "Run"', `label = "${name}"`);
    for (const name of ['Alt Tab', 'Alt Tab (previous)', 'Open Alt Tab', 'Open Demo', 'Open Demo settings']) allowed(write(repo, 'plugins/demo/plugin.toml', named(name)));
    for (const name of ['Alt Tab (Previous)', 'Restart Demo', 'Open Demo Settings']) denial(write(repo, 'plugins/demo/plugin.toml', named(name)));
});

test('key remapping keeps its own names', () => {
    const repo = fixture();
    assert.doesNotMatch(write(repo, 'plugins/keyremap/plugin.toml', MANIFEST.replace('label = "Run"', 'label = "Reload Config"')), /sentence case/);
});

test('an action that takes input is denied until it leaves the hotkey list', () => {
    const repo = fixture({ 'plugins/demo/qol-runtime.toml': `${RUNTIME}\n[action.run]\ndescription = "Run one light"\ninput = { light = "string" }\n` });
    const reason = denial(write(fixture(), 'plugins/demo/qol-runtime.toml', `${RUNTIME}\n[action.run]\ndescription = "Run one light"\ninput = { light = "string" }\n`));
    assert.match(reason, /Hotkey list offers an action a key cannot run: \[action\.run\] can be picked for a hotkey, but qol-runtime\.toml says it takes light/);
    assert.match(reason, /add hotkey = false to the action/);
    allowed(write(repo, 'plugins/demo/plugin.toml', MANIFEST.replace('args = ["run"]', 'args = ["run"]\nhotkey = false')));
    allowed(write(fixture(), 'plugins/demo/qol-runtime.toml', `${RUNTIME}\n[action.run]\ndescription = "Run"\n`));
    allowed(write(fixture(), 'plugins/demo/qol-runtime.toml', `${RUNTIME}\n[action.run]\ndescription = "Run"\ninput = {}\n`));
});

test('an action a settings row sends input to is denied until it leaves the hotkey list', () => {
    const slider = `${CONFIG}\n[field.lamps]\ntype = "status"\nlabel = "Lamps"\nquery = "status"\nhide_values = ["ok"]\nrow_slider = { action = "run", input = { id = "{id}" } }\n`;
    const reason = denial(write(fixture(), 'plugins/demo/qol-config.toml', slider));
    assert.match(reason, /\[action\.run\] can be picked for a hotkey, but a qol-config\.toml row sends it input/);
    const quiet = fixture({ 'plugins/demo/plugin.toml': MANIFEST.replace('args = ["run"]', 'args = ["run"]\nhotkey = false') });
    assert.doesNotMatch(write(quiet, 'plugins/demo/qol-config.toml', slider), /can be picked for a hotkey/);
});

const SIDES = '[action.lamp_on]\nlabel = "Turn lamp on"\nargs = ["run"]\n\n[action.lamp_off]\nlabel = "Turn lamp off"\nargs = ["run"]\n\n';
const FLIP = 'on = "lamp_on", off = "lamp_off"';
const STATE = 'query = "status", value = "lamp.lit"';
const LAMP_SOURCE = { 'plugins/demo/src/lamp.rs': 'fn sides() -> [&\'static str; 2] { ["lamp_on", "lamp_off"] }\n' };

const NAMED = 'verb = "toggle"\nthing = "lamp"\n';

function lamp({ sides = SIDES, named = NAMED, flip = `${FLIP}, ${STATE}`, extra = '' } = {}) {
    const toggle = flip === null ? '' : `[action.toggle_lamp]\n${named}label = "Toggle lamp"\npicture = "light:toggle"\n${extra}switch = { ${flip} }\n\n`;
    return MANIFEST.replace('[action.settings]', `${sides}${toggle}[action.settings]`);
}

function lampSwitch(fields) {
    const keys = { action: 'lamp_on', active_action: 'lamp_off', active_query: 'status', active_value_from: 'lamp.lit', ...fields };
    const lines = Object.entries(keys).map(([key, value]) => `${key} = "${value}"\n`).join('');
    return `${CONFIG}\n[field.lamp]\ntype = "action"\nlabel = "Lamp"\nvariant = "toggle"\n${lines}`;
}

test('an action is denied until it gives the verb and the thing its name is built from', () => {
    const repo = fixture();
    const parts = lines => MANIFEST.replace('verb = "run"\nthing = "demo"\n', lines);
    const cases = [
        ['', /\[action\.run\] has no verb and no thing/],
        ['verb = "run"\n', /\[action\.run\] has no thing/],
        ['thing = "demo"\n', /\[action\.run\] has no verb/],
        ['verb = "run"\nthing = " "\n', /\[action\.run\] has no thing/],
        ['verb = "run"\nthing = "demo"\nplace = "left"\n', /action\.run\.place is not a field/],
    ];
    for (const [lines, expected] of cases) assert.match(denial(write(repo, 'plugins/demo/plugin.toml', parts(lines))), expected);
    allowed(write(repo, 'plugins/demo/plugin.toml', parts('verb = "teleport"\nthing = "stuff"\n')));
    denial(write(repo, 'plugins/demo/plugin.toml', parts('hotkey = false\n')));
});

test('a settings action and the sides of a switch are named elsewhere', () => {
    const repo = fixture(LAMP_SOURCE);
    const settings = MANIFEST.replace('label = "Settings"', 'label = "Settings"\nverb = "open"\nthing = "settings"');
    assert.match(denial(write(repo, 'plugins/demo/plugin.toml', settings)), /\[action\.settings\] is a settings action, so verb and thing would name it twice/);
    allowed(write(repo, 'plugins/demo/plugin.toml', lamp()));
    const sides = SIDES.replace('label = "Turn lamp on"', 'label = "Turn lamp on"\nthing = "lamp"');
    assert.match(denial(write(repo, 'plugins/demo/plugin.toml', lamp({ sides }))), /\[action\.lamp_on\] is one side of a switch, so thing would name it twice/);
    assert.match(denial(write(repo, 'plugins/demo/plugin.toml', lamp({ named: '' }))), /\[action\.toggle_lamp\] has no verb and no thing/);
    assert.match(denial(write(repo, 'plugins/demo/plugin.toml', lamp({ flip: null }))), /\[action\.lamp_on\] has no verb and no thing/);
});

test('a tree whose manifest struct has no name parts is not asked for them', () => {
    const older = SCHEMA.replace(/    #\[serde\(default\)\]\n    pub (?:verb|thing): [^\n]+\n/g, '');
    const repo = fixture({ 'libs/plugin-api/src/lib.rs': older });
    assert.doesNotMatch(write(repo, 'plugins/demo/plugin.toml', MANIFEST.replace('verb = "run"\nthing = "demo"\n', '')), /not built from its parts/);
});

test('key remapping names its own actions', () => {
    assert.doesNotMatch(write(fixture(), 'plugins/keyremap/plugin.toml', MANIFEST.replace('verb = "run"\nthing = "demo"\n', '')), /not built from its parts/);
});

test('a switch names two key actions, and both parts of its state', () => {
    const repo = fixture(LAMP_SOURCE);
    const cases = [
        [{ sides: SIDES.replace('args = ["run"]', 'args = ["run"]\nhotkey = false') }, /names "lamp_on", which is not an action a key can run/],
        [{ flip: `on = "lamp_on", off = "lamp_out", ${STATE}` }, /names "lamp_out"/],
        [{ flip: `on = "lamp_on", off = "lamp_on", ${STATE}` }, /runs "lamp_on" for both On and Off/],
        [{ flip: `${FLIP}, query = "status"` }, /names a query without its value/],
    ];
    for (const [parts, expected] of cases) assert.match(denial(write(repo, 'plugins/demo/plugin.toml', lamp(parts))), expected);
});

test('a switch is denied until it says where its state is read', () => {
    const repo = fixture(LAMP_SOURCE);
    const own = { flip: FLIP, extra: 'args = ["run"]\n' };
    assert.match(denial(write(repo, 'plugins/demo/plugin.toml', lamp(own))), /\[action\.toggle_lamp\] names no query and value/);
    assert.match(denial(write(repo, 'plugins/demo/plugin.toml', lamp({ flip: `${FLIP}, query = "lamp_state", value = "lit"` }))), /reads "lamp_state", which qol-runtime\.toml does not declare as a query/);
    allowed(write(repo, 'plugins/demo/plugin.toml', lamp()));
});

test('a plugin does not announce a switch state that qol shows', () => {
    const says = text => fixture({ 'plugins/demo/src/lamp.rs': `${LAMP_SOURCE['plugins/demo/src/lamp.rs']}\nfn told() { banner("${text}"); }\n` });
    const denied = [
        ['Lamp on', NAMED],
        ['lamp off', NAMED],
        ['Lamp mute on', NAMED.replace('"toggle"', '"toggle-mute"')],
    ];
    for (const [text, named] of denied) assert.match(denial(write(says(text), 'plugins/demo/plugin.toml', lamp({ named }))), new RegExp(`is announced by the plugin itself as "${text}"`));
    for (const text of ['Lamp', 'Lamp switched on by its schedule']) allowed(write(says(text), 'plugins/demo/plugin.toml', lamp()));
});

test('a settings switch is denied until a key can flip the same state', () => {
    const bare = fixture({ ...LAMP_SOURCE, 'plugins/demo/plugin.toml': lamp({ sides: SIDES.replaceAll('args = ["run"]', 'args = ["run"]\nhotkey = false'), flip: null }) });
    assert.match(denial(write(bare, 'plugins/demo/qol-config.toml', lampSwitch())), /\[field\.lamp\] switches between "lamp_on" and "lamp_off", and no action in plugin\.toml puts it on a key/);
    const repo = fixture({ ...LAMP_SOURCE, 'plugins/demo/plugin.toml': lamp() });
    allowed(write(repo, 'plugins/demo/qol-config.toml', lampSwitch()));
    assert.match(denial(write(repo, 'plugins/demo/qol-config.toml', lampSwitch({ active_value_from: 'lamp.power' }))), /reads status\.lamp\.power, but \[action\.toggle_lamp\] reads status\.lamp\.lit/);
    assert.match(denial(write(repo, 'plugins/demo/qol-config.toml', lampSwitch({ active_action: 'lamp_on' }))), /runs "lamp_on" both ways/);
});

test('key remapping keeps its own switches', () => {
    assert.doesNotMatch(write(fixture(), 'plugins/keyremap/plugin.toml', lamp({ flip: null })), /Switch cannot be put on a key/);
});

function pictured(extra) {
    return `${MANIFEST}\n[action.again]\nlabel = "Run again"\nargs = ["run"]\n${extra}`;
}

const VERB_LISTS = 'libs/plugin-api/src/manifest/action_name.rs';
const VERBS = `pub(super) const STEPS: [Verb; 2] = [Verb::Brighten, Verb::TurnUp];

pub(super) const GLIDES: [Verb; 1] = [Verb::GlideLeft];

fn held(action: &ActionDecl) -> bool {
    action.continuous || action.while_held
}
`;

function heldBy(verb, keys) {
    return MANIFEST.replace('verb = "run"\n', `verb = "${verb}"\n${keys}`);
}

test('the verb of an action says what a held key does', () => {
    const repo = fixture({ [VERB_LISTS]: VERBS });
    const both = 'continuous = true\nwhile_held = true\n';
    const cases = [
        ['turn-up', '', /\[action\.run\] is named with "turn-up", one step up or down, but a held key runs it only once/],
        ['brighten', 'continuous = false\n', /a held key runs it only once/],
        ['run', 'continuous = true\n', /has continuous = true, but "run" is no step up or down/],
        ['glide-left', 'continuous = true\n', /only makes sense while its key is down, but has no while_held = true/],
        ['turn-up', both, /has while_held = true, but "turn-up" makes sense without a held key/],
    ];
    for (const [verb, keys, expected] of cases) assert.match(denial(write(repo, 'plugins/demo/plugin.toml', heldBy(verb, keys))), expected);
    for (const [verb, keys] of [['turn-up', 'continuous = true\n'], ['glide-left', both], ['run', '']]) {
        allowed(write(repo, 'plugins/demo/plugin.toml', heldBy(verb, keys)));
    }
});

const SEEN = `impl Verb {
    pub(super) fn seen(self) -> Seen {
        match self {
            Self::Open => Seen::OnScreen,
            Self::Restore => Seen::IfFound,
            Self::Clear => Seen::Hidden,
        }
    }
}
`;
const QUEUES = SOURCE.replace('Some("run") |', 'Some("run") => ReadResult::Command(Command::Run),\n        ').replace('fn main()', 'fn parse() -> ReadResult<Command>');

function named(verb, extra = '') {
    return fixture({ [VERB_LISTS]: SEEN, 'plugins/demo/plugin.toml': MANIFEST.replace('verb = "run"\n', `verb = "${verb}"\n${extra}`) });
}

test('an action whose result nobody sees must say what came of it', () => {
    assert.match(denial(write(named('clear'), 'plugins/demo/src/main.rs', QUEUES)), /Action ends without saying what came of it: \[action\.run\] is only queued here/);
    allowed(write(named('open'), 'plugins/demo/src/main.rs', QUEUES));
    allowed(write(named('clear', 'result = { seen = "on-screen", why = "the list empties" }\n'), 'plugins/demo/src/main.rs', QUEUES));
    assert.match(denial(write(named('open', 'result = { seen = "hidden", why = "no window opens" }\n'), 'plugins/demo/src/main.rs', QUEUES)), /Action ends without saying/);
    assert.match(denial(write(named('restore'), 'plugins/demo/src/main.rs', QUEUES)), /Action ends without saying[\s\S]*Told::nothing/);
    assert.match(denial(write(named('open', 'result = { seen = "if-found", why = "the next one may be missing" }\n'), 'plugins/demo/src/main.rs', QUEUES)), /Action ends without saying/);
});

test('a held key is judged only where the verb lists exist, and never for Key Remap', () => {
    const held = /Action and its verb disagree/;
    assert.doesNotMatch(write(fixture(), 'plugins/demo/plugin.toml', heldBy('turn-up', '')), held);
    assert.doesNotMatch(write(fixture({ [VERB_LISTS]: VERBS }), 'plugins/keyremap/plugin.toml', heldBy('turn-up', '')), held);
});

test('an action a key can run needs a picture of its own', () => {
    const repo = fixture();
    const denied = [
        ['', /\[action\.again\] has no picture, so its tile shows letters/],
        ['picture = ""\n', /has no picture/],
        ['picture = "letters:RA"\n', /shows letters \("letters:RA"\)/],
        ['picture = "run"\n', /has the same picture as \[action\.run\] \("run"\)/],
    ];
    for (const [extra, expected] of denied) assert.match(denial(write(repo, 'plugins/demo/plugin.toml', pictured(extra))), expected);
    for (const extra of ['picture = "sticky"\n', 'hotkey = false\n']) {
        assert.doesNotMatch(write(repo, 'plugins/demo/plugin.toml', pictured(extra)), /Choice has no picture of its own/);
    }
    assert.doesNotMatch(write(repo, 'plugins/keyremap/plugin.toml', pictured('')), /Choice has no picture of its own/);
});

function chooser(lines, pictures = '') {
    return `${CONFIG}\n[field.mode]\ntype = "select"\nlabel = "Mode"\n${lines}${pictures && `\n[field.mode.option_pictures]\n${pictures}`}`;
}

test('every fixed choice needs a picture of its own', () => {
    const found = content => lintFrom(fixture(), 'plugins/demo/qol-config.toml', content).filter(message => /^Choice has no picture of its own/.test(message));
    const pick = 'options = ["slow", "fast"]\n';
    assert.equal(found(chooser(pick)).length, 2);
    assert.match(found(chooser(pick, 'slow = "sticky"\n'))[0], /option "fast" has no picture/);
    assert.match(found(chooser(pick, 'slow = "sticky"\nfast = "letters:F"\n'))[0], /option "fast" shows letters/);
    assert.match(found(chooser(pick, 'slow = "sticky"\nfast = "sticky"\n'))[0], /option "fast" has the same picture as "slow"/);
    assert.deepEqual(found(chooser(pick, 'slow = "sticky"\nfast = "level:5"\n')), []);
});

test('choices a query finds need a picture to fall back on', () => {
    const found = content => lintFrom(fixture(), 'plugins/demo/qol-config.toml', content).filter(message => /^Looked-up choices have no picture/.test(message));
    const asked = 'query = "status"\n';
    assert.match(found(chooser(asked))[0], /\[field\.mode\] finds its choices with "status", but a choice that brings no picture has no lookup_picture to fall back on/);
    assert.match(found(chooser(`${asked}lookup_picture = "letters:M"\n`))[0], /shows letters/);
    assert.deepEqual(found(chooser(`${asked}lookup_picture = "mic"\n`)), []);
    const list = lines => `${CONFIG}\n[field.near]\ntype = "list"\nlabel = "Near"\nquery = "status"\n${lines}`;
    const lead = '\n[field.near.lead]\nlabel = "Search"\n';
    assert.equal(found(list(lead)).length, 1);
    assert.deepEqual(found(list(`lookup_picture = "mic"\n${lead}`)), []);
    assert.deepEqual(found(list('')), []);
});

test('a status field that never hides is denied, one that hides its normal states passes', () => {
    const repo = fixture();
    const loud = '\n[field.link]\ntype = "status"\nlabel = "Link"\nquery = "status"\n';
    const reason = denial(write(repo, 'plugins/demo/qol-config.toml', `${CONFIG}${loud}`));
    assert.match(reason, /Status row shows while all is well: \[field\.link\] is a status field with no hide_values, so its row is always shown/);
    assert.match(reason, /list the normal states in hide_values/);
    denial(write(repo, 'plugins/demo/qol-config.toml', `${CONFIG}${loud}hide_values = []\n`));
    allowed(write(repo, 'plugins/demo/qol-config.toml', `${CONFIG}${loud}hide_values = ["ok"]\n`));
});

test('an empty list says No plus what is missing', () => {
    const repo = fixture();
    const list = text => `${CONFIG}\n[field.found]\ntype = "status"\nlabel = "Found"\nquery = "status"\nhide_values = ["ok"]\nempty_message = "${text}"\n`;
    const reason = denial(write(repo, 'plugins/demo/qol-config.toml', list('Start an app to see it here.')));
    assert.match(reason, /Empty list does not name what is missing: \[field\.found\] words its empty list "Start an app to see it here\."/);
    for (const text of ['Nothing here yet', 'No devices yet', 'No devices.', 'No devices. Find one']) denial(write(repo, 'plugins/demo/qol-config.toml', list(text)));
    for (const text of ['No devices', 'No devices. Find one to pair it.']) allowed(write(repo, 'plugins/demo/qol-config.toml', list(text)));
});

test('a number with a min and a max is denied until it names a slider variant', () => {
    const repo = fixture();
    const level = '\n[field.level]\ntype = "number"\nlabel = "Level"\nactive_query = "status"\n';
    const bare = `${CONFIG}${level}min = 0\nmax = 10\n`;
    const reason = denial(write(repo, 'plugins/demo/qol-config.toml', bare));
    assert.match(reason, /Bounded number is not a slider: \[field\.level\] is a number with a min and a max but no slider variant/);
    assert.match(reason, /add variant = "slider", so the number drags/);
    denial(write(repo, 'plugins/demo/qol-config.toml', `${bare}variant = "danger"\n`));
    allowed(write(repo, 'plugins/demo/qol-config.toml', `${bare}variant = "slider"\n`));
    allowed(write(repo, 'plugins/demo/qol-config.toml', `${bare}hidden = true\n`));
    allowed(write(repo, 'plugins/demo/qol-config.toml', `${CONFIG}${level}min = 0\n`));
    allowed(write(repo, 'plugins/demo/qol-config.toml', `${CONFIG}${level}`));
});

test('the retired wide and level sliders are denied for the one slider', () => {
    const repo = fixture();
    const level = '\n[field.level]\ntype = "number"\nlabel = "Level"\nactive_query = "status"\nmin = 0\nmax = 10\n';
    for (const variant of ['wide_slider', 'level_slider']) {
        const reason = denial(write(repo, 'plugins/demo/qol-config.toml', `${CONFIG}${level}variant = "${variant}"\n`));
        assert.match(reason, new RegExp(`Slider variant is retired: \\[field\\.level\\] uses the retired variant "${variant}" instead of the one slider`));
        assert.match(reason, /use variant = "slider", the one slider; a live level is a flavor of it/);
        assert.doesNotMatch(reason, /Bounded number is not a slider/);
    }
    allowed(write(repo, 'plugins/demo/qol-config.toml', `${CONFIG}${level}variant = "slider"\n`));
});

test('a status map key the plugin never emits is denied, while emitted and boolean keys pass', () => {
    const repo = fixture({ 'plugins/demo/src/state.rs': EMITTER });
    const field = (map, keys) => CONFIG.replace('query = "status"', `query = "status"\n${map} = { ${keys} }`);
    allowed(write(repo, 'plugins/demo/qol-config.toml', field('label_map', 'ok = "Fine", true = "On", false = "Off"')));
    allowed(write(repo, 'plugins/demo/qol-config.toml', field('tone_map', 'ok = "success"')));
    const label = denial(write(repo, 'plugins/demo/qol-config.toml', field('label_map', 'ok = "Fine", no_target = "No dongle"')));
    assert.match(label, /Status value is never emitted: \[field\.state\] label_map maps the state "no_target", but no string or serialized enum variant in plugins\/demo\/src outside tests emits it/);
    assert.doesNotMatch(label, /"ok"/);
    assert.match(label, /emit the state from the plugin or delete it from the map/);
    const tone = denial(write(repo, 'plugins/demo/qol-config.toml', field('tone_map', 'ok = "success", offline = "danger"')));
    assert.match(tone, /tone_map maps the state "offline"/);
});

test('a status state emitted as a serialized enum variant passes', () => {
    const lifecycle = '#[derive(Serialize)]\n#[serde(rename_all = "snake_case")]\npub enum Lifecycle {\n    Idle,\n    StillListening,\n    #[serde(rename = "halt")]\n    Stopping,\n}\n';
    const repo = fixture({ 'plugins/demo/src/state.rs': EMITTER, 'plugins/demo/src/lifecycle.rs': lifecycle });
    allowed(write(repo, 'plugins/demo/qol-config.toml', CONFIG.replace('query = "status"', 'query = "status"\nlabel_map = { idle = "Idle", still_listening = "Listening", halt = "Halting" }')));
    const unserialized = fixture({ 'plugins/demo/src/state.rs': EMITTER, 'plugins/demo/src/lifecycle.rs': lifecycle.replace('#[derive(Serialize)]\n', '') });
    const reason = denial(write(unserialized, 'plugins/demo/qol-config.toml', CONFIG.replace('query = "status"', 'query = "status"\nlabel_map = { still_listening = "Listening" }')));
    assert.match(reason, /maps the state "still_listening"/);
});

test('a state listed in both status maps is reported once', () => {
    const repo = fixture();
    const reason = denial(write(repo, 'plugins/demo/qol-config.toml', CONFIG.replace('query = "status"', 'query = "status"\nlabel_map = { gone = "Gone" }\ntone_map = { gone = "danger" }')));
    assert.equal(reason.match(/maps the state "gone"/g).length, 1);
});

test('a status map is not judged when the plugin has no source of its own', () => {
    const repo = fixture({ 'plugins/demo/src/main.rs': null });
    allowed(write(repo, 'plugins/demo/qol-config.toml', CONFIG.replace('query = "status"', 'query = "status"\nlabel_map = { gone = "Gone" }')));
});

test('a setting read only in one OS platform file needs platforms naming that OS', () => {
    for (const [file, system] of [['platform/linux.rs', 'linux'], ['platform/macos/mod.rs', 'macos'], ['platform/windows/input.rs', 'windows'], ['macos.rs', 'macos']]) {
        const repo = adapterRepo(file);
        const reason = denial(write(repo, 'plugins/demo/qol-config.toml', `${CONFIG}${ADAPTER_FIELD}`));
        assert.match(reason, new RegExp(`Setting is read on one OS only: \\[field\\.adapter\\] stores "adapter", which is read only in plugins/demo/src/${file.replace(/[./]/g, '\\$&')} \\(${system} code\\), but neither the field nor its section declares platforms`));
        assert.match(reason, /add platforms = \[\.\.\.\] naming the OSes whose code reads it, or read it on the others/);
        allowed(write(repo, 'plugins/demo/qol-config.toml', `${CONFIG}${ADAPTER_FIELD}platforms = ["${system}"]\n`));
    }
});

test('section platforms cover a field read only in one OS platform file', () => {
    const repo = adapterRepo('platform/linux.rs');
    const sectioned = (platforms, field = '') => `${CONFIG}\n[section.host]\nlabel = "Host"\ndescription = "The host system."\n${platforms}\n[field.adapter]\ntype = "string"\nlabel = "Adapter"\nconfig_key = "adapter"\nsection = "host"\n${field}`;
    allowed(write(repo, 'plugins/demo/qol-config.toml', sectioned('platforms = ["linux"]\n')));
    assert.match(denial(write(repo, 'plugins/demo/qol-config.toml', sectioned(''))), /neither the field nor its section declares platforms/);
    assert.match(denial(write(repo, 'plugins/demo/qol-config.toml', sectioned('platforms = ["linux", "macos"]\n'))), /declares platforms macos, but it is read only in plugins\/demo\/src\/platform\/linux\.rs \(linux code\)/);
});

test('platforms naming an OS no reader covers is denied', () => {
    const repo = adapterRepo('platform/linux.rs');
    const reason = denial(write(repo, 'plugins/demo/qol-config.toml', `${CONFIG}${ADAPTER_FIELD}platforms = ["linux", "windows"]\n`));
    assert.match(reason, /declares platforms windows, but it is read only in plugins\/demo\/src\/platform\/linux\.rs \(linux code\)/);
});

test('readers in several OS files are covered by the union of their platforms', () => {
    const repo = adapterRepo('platform/linux.rs', { 'plugins/demo/src/platform/macos.rs': ADAPTER });
    allowed(write(repo, 'plugins/demo/qol-config.toml', `${CONFIG}${ADAPTER_FIELD}platforms = ["linux", "macos"]\n`));
    denial(write(repo, 'plugins/demo/qol-config.toml', `${CONFIG}${ADAPTER_FIELD}`));
});

test('a setting read in the platform code of every OS needs no platforms', () => {
    const repo = adapterRepo('platform/linux.rs', { 'plugins/demo/src/platform/macos.rs': ADAPTER, 'plugins/demo/src/platform/windows/mod.rs': ADAPTER });
    allowed(write(repo, 'plugins/demo/qol-config.toml', `${CONFIG}${ADAPTER_FIELD}`));
});

test('a setting also read in shared code needs no platforms', () => {
    const repo = adapterRepo('platform/linux.rs', { 'plugins/demo/src/shared.rs': ADAPTER });
    allowed(write(repo, 'plugins/demo/qol-config.toml', `${CONFIG}${ADAPTER_FIELD}`));
    allowed(write(repo, 'plugins/demo/qol-config.toml', `${CONFIG}${ADAPTER_FIELD}platforms = ["linux", "windows"]\n`));
});

test('a plugin directory named after an OS does not make its shared code platform code', () => {
    const repo = fixture({ 'plugins/linux/Cargo.toml': CARGO, 'plugins/linux/plugin.toml': MANIFEST, 'plugins/linux/qol-config.toml': CONFIG, 'plugins/linux/qol-runtime.toml': RUNTIME, 'plugins/linux/src/main.rs': `${SOURCE}${ADAPTER}` });
    allowed(write(repo, 'plugins/linux/qol-config.toml', `${CONFIG}${ADAPTER_FIELD}`));
});

test('a runtime entry the plugin never mentions is denied', () => {
    const repo = fixture();
    const reason = denial(write(repo, 'plugins/demo/qol-runtime.toml', `${RUNTIME}\n[action.reset]\ndescription = "Reset"\n`));
    assert.match(reason, /\[action\.reset\] is declared, but neither plugins\/demo\/src nor its path dependencies mention "reset"/);
});

test('an edit that keeps an existing violation is allowed and one that adds a violation is denied', () => {
    const broken = MANIFEST.replace('icon = "gear"', 'icon = "cog"');
    const repo = fixture({ 'plugins/demo/plugin.toml': broken });
    allowed(edit(repo, 'plugins/demo/plugin.toml', 'name = "Demo"', 'name = "Demo plugin"'));
    assert.match(denial(edit(repo, 'plugins/demo/plugin.toml', 'label = "Run"', 'label = "Run"\nhint = 1')), /action\.run\.hint is not a field of ActionDecl/);
});

test('a source edit that drops a handled token is denied', () => {
    const repo = fixture({}, { commit: true });
    const reason = denial(edit(repo, 'plugins/demo/src/main.rs', 'Some("run") | ', ''));
    assert.match(reason, /This edit to main\.rs leaves a plugin contract declaration the code does not honour/);
    assert.match(reason, /\[action\.run\] reaches the plugin as "run"/);
    allowed(edit(repo, 'plugins/demo/src/main.rs', 'fn main() {', 'fn main() {\n    let _ = 1;'));
});

test('a changed file on disk is re-read rather than served from the cache', () => {
    const manifest = `${MANIFEST}\n[action.export]\nlabel = "Export"\nverb = "open"\nthing = "export"\npicture = "copy-path"\nargs = ["export"]\n`;
    for (const commit of [false, true]) {
        const repo = fixture({}, { commit });
        assert.match(denial(write(repo, 'plugins/demo/plugin.toml', manifest)), /\[action\.export\] reaches the plugin as "export"/);
        assert.ok(fs.existsSync(path.join(repo.temp, 'qol-plugin-contract', 'facts.json')));
        fs.writeFileSync(repo.file('plugins/demo/src/main.rs'), SOURCE.replace('Some("status")', 'Some("status") | Some("export")'));
        allowed(write(repo, 'plugins/demo/plugin.toml', manifest));
    }
});

test('files outside the contract surface or outside a qol repo are ignored', () => {
    const broken = MANIFEST.replace('icon = "gear"', 'icon = "cog"');
    const repo = fixture();
    allowed(write(repo, 'plugins/demo/README.md', broken));
    allowed(write(repo, 'examples/plugin.toml', broken));
    allowed(write(repo, 'plugins/demo/src/tests.rs', SOURCE));
    allowed(hook(repo, { tool_name: 'Read', tool_input: { file_path: repo.file('plugins/demo/plugin.toml') } }));
    allowed(write(fixture({}, { outside: true }), 'plugins/demo/plugin.toml', broken));
});

test('lint mode reports every finding in a contract file with its line', () => {
    const repo = fixture({ 'plugins/demo/plugin.toml': MANIFEST.replace('icon = "gear"', 'icon = "cog"') });
    const env = { ...process.env, TMPDIR: repo.temp, TEMP: repo.temp, TMP: repo.temp };
    const runner = `const lint = require(${JSON.stringify(HOOK)});
const file = process.argv[1];
process.stdout.write(JSON.stringify(lint.lintFile(file, require('fs').readFileSync(file, 'utf8'))));`;
    const result = spawnSync(process.execPath, ['-e', runner, repo.file('plugins/demo/plugin.toml')], { encoding: 'utf8', env });
    assert.equal(result.status, 0, result.stderr);
    const messages = JSON.parse(result.stdout);
    assert.equal(messages.length, 1);
    assert.match(messages[0], /^Icon names no mark in plugin\.toml: \[plugin\] icon = "cog" is not a qol_theme mark name.* \(line 4\)\.\n\[qol-plugin-contract\]/);
});

test('existing debt whose wording changes is not re-reported as added', () => {
    const item = '{ type = "action", id = "run", label = "Run" }';
    const debt = MANIFEST.replace('items = []', `items = [${item}]`);
    const repo = fixture({ 'plugins/demo/plugin.toml': debt }, { commit: true });
    allowed(edit(repo, 'plugins/demo/plugin.toml', `items = [${item}]`, `items = [${item}, ${item}]`));
});

test('a second copy of an existing finding is still reported as added', () => {
    const once = '[[shortcuts]]\nid = "go"\nname = "Go"\naction = "run"\nexport_to_launcher = false\n\n[[shortcuts]]\nid = "go"\nname = "Again"\naction = "run"\nexport_to_launcher = false\n';
    const repo = fixture({ 'plugins/demo/plugin.toml': `${MANIFEST}\n${once}` }, { commit: true });
    const reason = denial(write(repo, 'plugins/demo/plugin.toml', `${MANIFEST}\n${once}\n[[shortcuts]]\nid = "go"\nname = "Third"\naction = "run"\nexport_to_launcher = false\n`));
    assert.match(reason, /leaves a plugin contract declaration the code does not honour/);
    assert.match(reason, /id "go" appears more than once/);
});

test('lint mode against a base reports only findings the contract file added', () => {
    const broken = MANIFEST.replace('icon = "gear"', 'icon = "cog"');
    const repo = fixture({ 'plugins/demo/plugin.toml': broken });
    const env = { ...process.env, TMPDIR: repo.temp, TEMP: repo.temp, TMP: repo.temp };
    const runner = `const lint = require(${JSON.stringify(HOOK)});
const [file, baseline] = process.argv.slice(1);
process.stdout.write(JSON.stringify(lint.lintFile(file, require('fs').readFileSync(file, 'utf8'), baseline)));`;
    const lintAgainst = baseline => {
        const result = spawnSync(process.execPath, ['-e', runner, repo.file('plugins/demo/plugin.toml'), baseline], { encoding: 'utf8', env });
        assert.equal(result.status, 0, result.stderr);
        return JSON.parse(result.stdout);
    };
    assert.deepEqual(lintAgainst(broken), []);
    assert.deepEqual(lintAgainst(broken.replace('[menu]', '[menu]\nunused = 1')), []);
    const added = lintAgainst(MANIFEST);
    assert.equal(added.length, 1);
    assert.match(added[0], /^Icon names no mark in plugin\.toml: \[plugin\] icon = "cog"/);
});

const MAC_CODE = 'plugins/demo/src/platform/macos.rs';
const NO_RUN = 'const NO_RUN: NotHere = NotHere::new(&["run"], "macOS has no demo");\n\nfn start() -> Result<()> {\n    Err(NO_RUN.into())\n}\n';
const BARE = 'fn start() -> Result<()> {\n    anyhow::bail!("macOS has no demo")\n}\n';
const ELSEWHERE = 'args = ["run"]\nplatforms = ["linux", "windows"]\n';

function narrowed(text = MANIFEST) {
    return text.replace('args = ["run"]\n', ELSEWHERE);
}

test('an action is offered only where its code can run it', () => {
    const repo = fixture({ [MAC_CODE]: NO_RUN, 'plugins/demo/plugin.toml': null });
    assert.match(denial(write(repo, 'plugins/demo/plugin.toml', MANIFEST)), /\[action\.run\] is offered on macOS, where plugins\/demo\/src\/platform\/macos\.rs:1 says it cannot run/);
    allowed(write(repo, 'plugins/demo/plugin.toml', narrowed()));
    allowed(write(repo, 'plugins/demo/plugin.toml', MANIFEST.replace('icon = "gear"', 'icon = "gear"\nplatforms = ["linux"]')));
    const everywhere = fixture({ 'plugins/demo/plugin.toml': null });
    assert.match(denial(write(everywhere, 'plugins/demo/plugin.toml', narrowed())), /\[action\.run\] is not offered on macOS, but no NotHere there says why/);
});

test('what leads to an action is offered only where the action is', () => {
    const repo = fixture({ [MAC_CODE]: NO_RUN, 'plugins/demo/plugin.toml': narrowed() });
    const shortcut = '\n[[shortcuts]]\nid = "go"\nname = "Run demo"\naction = "run"\nexport_to_launcher = true\n';
    assert.match(denial(write(repo, 'plugins/demo/plugin.toml', narrowed() + shortcut)), /shortcuts\[0\] leads to "run" on macOS, where it cannot run/);
    const row = extra => `${CONFIG}\n[field.start]\ntype = "action"\nlabel = "Start"\naction = "run"\n${extra}`;
    assert.match(denial(write(repo, 'plugins/demo/qol-config.toml', row(''))), /field\.start leads to "run" on macOS, where it cannot run/);
    assert.doesNotMatch(write(repo, 'plugins/demo/qol-config.toml', row('platforms = ["linux", "windows"]\n')), /cannot run/);
});

test('a system that only refuses names the actions it takes away', () => {
    const bare = /macos\.rs:1 System refuses without saying which actions it takes away: fn start only refuses on macOS/;
    assert.match(denial(write(fixture(), MAC_CODE, BARE)), bare);
    assert.match(denial(write(fixture(), MAC_CODE, NO_RUN.replace('"run"', '"fly"'))), /NotHere names "fly", which plugin\.toml does not declare/);
    allowed(write(fixture({ 'plugins/demo/plugin.toml': narrowed() }), MAC_CODE, NO_RUN));
    allowed(write(fixture(), 'plugins/demo/src/platform/linux.rs', 'fn start() -> Result<()> {\n    let demo = find()?;\n    demo.ok_or_else(|| anyhow!("no demo is open"))\n}\n'));
});

test('lint mode shows a refusal on the source file that holds it', () => {
    const repo = fixture({ [MAC_CODE]: BARE });
    const [found, ...more] = lintFrom(repo, MAC_CODE, BARE);
    assert.match(found, /fn start only refuses on macOS/);
    assert.deepEqual(more, []);
    assert.deepEqual(lintFrom(repo, MAC_CODE, BARE, BARE), []);
});

test('a tree whose actions name no systems is not asked where they run', () => {
    const older = SCHEMA.replace('while_held: bool,\n    #[serde(default)]\n    pub platforms: Option<Vec<String>>,', 'while_held: bool,');
    assert.notEqual(older, SCHEMA);
    allowed(write(fixture({ 'libs/plugin-api/src/lib.rs': older }), MAC_CODE, BARE));
});

test('mentions accepts a literal or two literals joined directly or by a separator', () => {
    const { mentions } = require(HOOK);
    const strings = new Set(['run', 'set_', 'pointer_speed', 'touchpad', 'on']);
    assert.ok(mentions(strings, 'run'));
    assert.ok(mentions(strings, 'set_pointer_speed'));
    assert.ok(mentions(strings, 'touchpad_on'));
    assert.ok(!mentions(strings, 'touchpad_onn'));
    assert.ok(!mentions(strings, 'export'));
});

const ROOT_SENTENCE = 'Switch the demo on and watch its state.';

function withText(text) {
    return CONFIG.replace(ROOT_SENTENCE, text);
}

function lintFrom(repo, rel, content, baseline) {
    const env = { ...process.env, TMPDIR: repo.temp, TEMP: repo.temp, TMP: repo.temp };
    const runner = `const lint = require(${JSON.stringify(HOOK)});
const [file, content, baseline] = process.argv.slice(1);
process.stdout.write(JSON.stringify(lint.lintFile(file, content, baseline === '-' ? null : baseline)));`;
    const result = spawnSync(process.execPath, ['-e', runner, repo.file(rel), content, baseline === undefined ? '-' : baseline], { encoding: 'utf8', env });
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout);
}

test('apply-step: text that asks for a restart or an apply is denied with its line', () => {
    const repo = fixture();
    const reason = denial(write(repo, 'plugins/demo/qol-config.toml', withText('Switch the demo on. Restart Demo to apply.')));
    assert.match(reason, /plugins\/demo\/qol-config\.toml:3 Setting text asks for a restart or an apply: description says "Restart Demo to apply"/);
    assert.match(reason, /every qol setting does/);
});

test('apply-step: every text key is read, including labels and label maps', () => {
    const repo = fixture();
    const file = 'plugins/demo/qol-config.toml';
    const found = content => lintFrom(repo, file, content).filter(message => /^Setting text asks for a restart or an apply/.test(message));
    const field = lines => `${CONFIG}\n[field.shown]\ntype = "status"\nlabel = "Shown"\nquery = "status"\nhide_values = ["ok"]\n${lines}\n`;
    assert.equal(found(field('description = "Takes effect after the next restart."')).length, 1);
    assert.equal(found(field('card_description = "Press Apply to keep the change."')).length, 1);
    assert.equal(found(field('row_subtitle = "Needs a restart."')).length, 1);
    assert.equal(found(field('label_map = { ok = "Restart to apply" }')).length, 1);
    assert.equal(found(`${CONFIG}\n[[field.shown.row_controls]]\nitem_label = "Restart required"\n`).length, 1);
    assert.equal(found(CONFIG.replace('label = "Enabled"', 'label = "Restart required"')).length, 1);
});

test('apply-step: ordinary sentences with the same words pass', () => {
    const repo = fixture();
    const fine = [
        'Apply a theme to the whole window.',
        'Restart the daemon when it crashes.',
        'Reload devices from the bridge.',
        'Pick the preset to apply.',
        'Select the profile to apply to new windows.',
        'How long to wait before restart attempts.',
        'What updates wait on this computer, when they install, and when it restarts.',
        'Applies to every window.',
    ];
    for (const sentence of fine) allowed(write(repo, 'plugins/demo/qol-config.toml', withText(sentence)));
});

test('apply-step: a key that is not text is not read', () => {
    const repo = fixture();
    const file = 'plugins/demo/qol-config.toml';
    const found = content => lintFrom(repo, file, content).filter(message => /^Setting text asks for a restart or an apply/.test(message));
    assert.deepEqual(found(CONFIG.replace('config_key = "general.enabled"', 'config_key = "restart_to_apply"')), []);
    assert.deepEqual(found(`${CONFIG}\n[field.shown]\ntype = "status"\nlabel = "Shown"\nquery = "status"\nhide_values = ["Restart to apply"]\n`), []);
});

test('apply-step: text left in the file is denied by an edit that does not touch it', () => {
    const debt = withText('Switch the demo on. Restart Demo to apply.');
    const repo = fixture({ 'plugins/demo/qol-config.toml': debt }, { commit: true });
    denial(edit(repo, 'plugins/demo/qol-config.toml', 'title = "Demo"', 'title = "Demo tool"'));
    allowed(write(repo, 'plugins/demo/qol-config.toml', CONFIG));
});

test('apply-step: lint reports it with or without a base, and an edit to source is not blamed', () => {
    const debt = withText('Switch the demo on. Restart Demo to apply.');
    const repo = fixture({ 'plugins/demo/qol-config.toml': debt });
    const file = 'plugins/demo/qol-config.toml';
    for (const baseline of [undefined, debt, CONFIG]) {
        const messages = lintFrom(repo, file, debt, baseline);
        assert.equal(messages.length, 1, String(baseline));
        assert.match(messages[0], /^Setting text asks for a restart or an apply in qol-config\.toml: description says "Restart Demo to apply".* \(line 3\)\.\n\[qol-plugin-contract\]/);
    }
    assert.deepEqual(lintFrom(repo, file, CONFIG, debt), []);
    assert.deepEqual(lintFrom(repo, file, CONFIG), []);
    allowed(write(fixture({ 'plugins/demo/qol-config.toml': debt }), 'plugins/demo/src/main.rs', SOURCE));
});

const LIMIT_FIELD = '\n[field.limit]\ntype = "number"\nlabel = "Limit"\nconfig_key = "limit"\ndefault = 5\n';
const limitConfig = body => `use serde::Deserialize;

#[derive(Deserialize)]
pub struct Limits {
    pub limit: u32,
}

impl Default for Limits {
    fn default() -> Self {
        Self { limit: 5 }
    }
}

${body}
`;

function limitRepo(body, caller = '', extra = {}) {
    return fixture({ 'plugins/demo/src/config/mod.rs': limitConfig(body), 'plugins/demo/src/run.rs': caller, ...extra });
}

const limitVerdict = repo => write(repo, 'plugins/demo/qol-config.toml', `${CONFIG}${LIMIT_FIELD}`);

test('setting-use: a setting that code outside the config module reads passes', () => {
    allowed(limitVerdict(limitRepo('', 'fn run(limits: &Limits) { keep(limits.limit); }')));
    allowed(limitVerdict(limitRepo('', 'fn run(limits: Limits) { let Limits { limit } = limits; keep(limit); }')));
});

test('setting-use: a setting only filled in, or read only by config code, is denied', () => {
    const filled = denial(limitVerdict(limitRepo('', 'fn run() -> Limits { Limits { limit: 9 } }')));
    assert.match(filled, /Setting does nothing outside its settings page: \[field\.limit\] stores "limit", which is never read, only filled in/);
    for (const body of ['impl Limits { pub fn cap(&self) -> u32 { self.limit } }', 'impl Limits { pub fn validate(&self) -> bool { self.limit > 0 } }']) {
        const caller = body.includes('validate') ? 'fn run(limits: &Limits) { limits.validate(); }' : '';
        assert.match(denial(limitVerdict(limitRepo(body, caller))), /is read only by the config code itself, and nothing outside it calls what reads it/);
    }
});

test('setting-use: a read inside the config module counts through the function other code calls', () => {
    allowed(limitVerdict(limitRepo('impl Limits { pub fn caps(&self) -> [u32; 1] { [self.limit] } }', 'fn run(limits: &Limits) { keep(limits.caps()); }')));
    allowed(limitVerdict(limitRepo('impl Limits { fn cap(&self) -> u32 { self.limit }\n pub fn policy(&self) -> u32 { self.cap() } }', 'fn run(limits: &Limits) { keep(limits.policy()); }')));
    allowed(limitVerdict(limitRepo('pub fn cap(limits: &Limits) -> u32 { limits.limit }', 'use crate::config::cap;\nfn run(limits: &Limits) { keep(cap(limits)); }')));
    allowed(limitVerdict(limitRepo('impl From<Limits> for Policy { fn from(limits: Limits) -> Self { Self::new(limits.limit) } }', 'fn run(limits: Limits) { let policy: Policy = limits.into(); }')));
});

test('setting-use: a setting kept in a map needs its key named outside the config module', () => {
    const map = caller => fixture({ 'plugins/demo/src/config.rs': 'use serde::Deserialize;\n#[derive(Deserialize)]\npub struct Keys {\n    pub keys: std::collections::BTreeMap<String, String>,\n}\n', 'plugins/demo/src/run.rs': caller });
    const field = `${CONFIG}\n[field.close]\ntype = "string"\nlabel = "Close"\nconfig_key = "keys.close"\n`;
    allowed(write(map('fn run() { bind("close"); }'), 'plugins/demo/qol-config.toml', field));
    assert.match(denial(write(map(''), 'plugins/demo/qol-config.toml', field)), /is named only by the config code itself/);
});

const TRAY_PAGE = 'apps/tray/src/features/plugin_store/server/settings/core_config.rs';
const TRAY_CONFIG = 'apps/tray/src/settings_surface/core-config.toml';
const TRAY_FIELDS = '[field.hold]\ntype = "boolean"\nlabel = "Hold"\n\n[field.stay]\ntype = "number"\nlabel = "Stay"\n';
const TRAY_FILES = {
    [TRAY_PAGE]: `fn current_config() -> CoreConfig {
    let stay = crate::features::looks::stay();
    CoreConfig { hold: crate::features::hold::enabled().unwrap_or(true), stay }
}
`,
    [TRAY_CONFIG]: TRAY_FIELDS,
    'apps/tray/src/features/hold.rs': 'pub fn enabled() -> Option<bool> { read() }\npub fn set(on: bool) { if enabled() == Some(on) { return; } }\n',
    'apps/tray/src/features/looks/mod.rs': `struct Looks { stay: f64, other: f64 }
fn settings() -> Looks { from_stored(&load()) }
fn from_stored(stored: &Map) -> Looks { Looks { stay: number(stored, STAY_KEY), other: number(stored, OTHER_KEY) } }
pub fn stay() -> f64 { settings().stay }
`,
    'apps/tray/src/app.rs': 'fn start() { if crate::features::hold::enabled() == Some(true) { apply(); } }\n',
    'libs/toast/src/lib.rs': 'pub fn stay() -> f64 { read(names::STAY_KEY) }\n',
};

test('setting-use: a tray setting used through its function or its stored key passes', () => {
    allowed(write(fixture({ ...TRAY_FILES, [TRAY_CONFIG]: null }), TRAY_CONFIG, TRAY_FIELDS));
    allowed(write(fixture({ ...TRAY_FILES, [TRAY_CONFIG]: null, 'apps/tray/src/app.rs': 'use crate::features::hold::enabled;\nfn start() { enabled(); }\n' }), TRAY_CONFIG, TRAY_FIELDS));
});

test('setting-use: a tray setting only the settings page reads is denied', () => {
    for (const app of ['', 'fn start() { crate::features::hold::set(true); }\n', 'fn start() { other::enabled(); }\n', 'fn enabled() {}\nfn start() { enabled(); }\n', '#[cfg(test)]\nmod tests { fn t() { crate::features::hold::enabled(); } }\n']) {
        const reason = denial(write(fixture({ ...TRAY_FILES, [TRAY_CONFIG]: null, 'apps/tray/src/app.rs': app }), TRAY_CONFIG, TRAY_FIELDS));
        assert.match(reason, /\[field\.hold\] stores a setting that is read through hold::enabled, which only the settings page calls/);
        assert.doesNotMatch(reason, /field\.stay/);
    }
    const other = fixture({ ...TRAY_FILES, [TRAY_CONFIG]: null, 'libs/toast/src/lib.rs': 'pub fn other() -> f64 { read(names::OTHER_KEY) }\n' });
    assert.match(denial(write(other, TRAY_CONFIG, TRAY_FIELDS)), /\[field\.stay\] stores a setting that is read through looks::stay/);
});

test('setting-use: a tray setting the page never fills, or fills by hand, is denied', () => {
    const repo = fixture(TRAY_FILES);
    assert.match(denial(write(repo, TRAY_CONFIG, `${TRAY_FIELDS}\n[field.extra]\ntype = "boolean"\nlabel = "Extra"\n`)), /\[field\.extra\] stores a setting that no struct in .* fills/);
    assert.match(denial(edit(repo, TRAY_PAGE, 'crate::features::hold::enabled().unwrap_or(true)', 'true')), /CoreConfig fills without calling a function that reads it/);
    allowed(write(repo, TRAY_CONFIG, `${TRAY_FIELDS}\n[field.now]\ntype = "status"\nlabel = "Now"\n`));
});

test('setting-use: an edit that drops the last use of a tray setting is denied, others pass', () => {
    const repo = fixture(TRAY_FILES, { commit: true });
    assert.match(denial(edit(repo, 'apps/tray/src/app.rs', 'crate::features::hold::enabled() == Some(true)', 'true')), /\[field\.hold\]/);
    assert.match(denial(edit(repo, 'libs/toast/src/lib.rs', 'names::STAY_KEY', '"stay"')), /\[field\.stay\]/);
    allowed(edit(repo, 'apps/tray/src/app.rs', 'apply();', 'apply(); more();'));
});

const PAGE_LIST = /^Settings page mixes a list with other fields/;
const INLINE_LIST = '[field.saved]\ntype = "list"\ninline = true\n';

function pageLists(text, file = 'plugins/demo/qol-config.toml', baseline = null) {
    const repo = fixture();
    return lintFrom(repo, file, text, baseline).filter(message => PAGE_LIST.test(message));
}

test('page-list: a field with a value or a second inline list beside an inline list is reported', () => {
    const beside = [
        '[field.on]\ntype = "boolean"\n',
        '[field.more]\ntype = "list"\ninline = true\n',
        '[field.radio]\ntype = "page"\nquery = "radio"\n',
        '[field.radio]\ntype = "page"\naction = "radio_on"\n',
        '[field.scan]\ntype = "action"\nvariant = "toggle"\n',
        '[field.scan]\ntype = "action"\nquery = "scanning"\n',
        '[field.health]\ntype = "status"\n',
        '[field.cards]\ntype = "list"\n',
    ];
    for (const extra of beside) assert.equal(pageLists(INLINE_LIST + extra).length, 1, extra);
    const [message] = pageLists(`${INLINE_LIST}${beside[0]}`);
    assert.match(message, /\[field\.saved\] is an inline list on the same page as \[field\.on\] \(line 1\)/);
});

test('page-list: commands, page rows, passing notices and hidden fields may stand beside an inline list', () => {
    const beside = [
        '',
        '[field.scan]\ntype = "action"\n',
        '[field.radio]\ntype = "page"\n',
        '[field.find]\ntype = "list"\n\n[[field.find.lead.actions]]\naction = "scan"\n',
        '[field.health]\ntype = "list"\nhide_when_empty = true\n',
        '[field.health]\ntype = "status"\nhide_values = ["ok"]\n',
        '[field.on]\ntype = "boolean"\nhidden = true\n',
        '[field.more]\ntype = "list"\ndetached = true\n',
    ];
    for (const extra of beside) assert.deepEqual(pageLists(INLINE_LIST + extra), [], extra);
    assert.deepEqual(pageLists('[field.on]\ntype = "boolean"\n\n[field.cards]\ntype = "list"\n'), []);
});

test('page-list: sections share the first page until one names its own', () => {
    const sections = page => `[section.a]\n\n[section.b]\n${page}\n[field.on]\ntype = "boolean"\nsection = "a"\n\n[field.saved]\ntype = "list"\ninline = true\nsection = "b"\n`;
    assert.equal(pageLists(sections('')).length, 1);
    assert.deepEqual(pageLists(sections('page = "saved_page"\n')), []);
});

test('page-list: a tray config and an unchanged file are judged too', () => {
    const mixed = `${INLINE_LIST}[field.on]\ntype = "boolean"\n`;
    assert.equal(pageLists(mixed, 'apps/tray/src/demo-config.toml').length, 1);
    assert.equal(pageLists(mixed, 'plugins/demo/qol-config.toml', mixed).length, 1);
});
