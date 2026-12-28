'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const HOOK = path.join(__dirname, '..', 'bin', 'check-qol-arch-code.cjs');
const GUARD = path.join(__dirname, '..', 'bin', 'qol-design-guard.cjs');
const { designViolations, newViolations } = require(GUARD);
const { oneLookViolations } = require(path.join(__dirname, '..', 'bin', 'one-look.cjs'));

const THEME = `pub const HEIGHT_INLINE: f32 = 28.0;
pub const HEIGHT_CONTROL: f32 = 36.0;
pub const HEIGHT_SETTING_ROW: f32 = 52.0;
pub const HEIGHT_LADDER: [f32; 3] = [
    HEIGHT_INLINE,
    HEIGHT_CONTROL,
    HEIGHT_SETTING_ROW,
];
pub const LIST_ENTRY_HEIGHTS: [f32; 1] = [32.0];
pub const RADIUS_CONTROL: f32 = 6.0;
pub const RADIUS_LADDER: [f32; 1] = [RADIUS_CONTROL];
pub const SPACE_INSET: f32 = 8.0;
pub const SPACE_PAD: f32 = 16.0;
pub const SPACE_LADDER: [f32; 2] = [
    SPACE_INSET,
    SPACE_PAD,
];
`;

const COMPLIANT_PAGE = `use gpui::*;
use qol_gpui::settings_panel::{intent, settings_list, SettingsGroupHeader, CustomSettingsBreadcrumbs};

impl CustomSettingsBreadcrumbs for PeersView {
    fn settings_hints(&self) -> Option<CustomHints> {
        Some(CustomHints { left: vec![SettingsHint::new(Key::ENTER, "open")], right: Vec::new() })
    }
}

impl PeersView {
    fn on_key(&mut self, key: &str) {
        match intent(key, None, false) {
            _ => {}
        }
    }

    fn render_list(&self) -> AnyElement {
        let range = self.list.visible_range(3);
        settings_list()
            .child(SettingsGroupHeader::new("peers", Some("computers you linked".into()), kit()))
            .child(SettingsRow::setting("peer", kit()).opens(true).on_click(|_, _, _| {}).child(settings_value_group()))
            .child(kit().scroll_cue(ScrollSource::Window { first: range.start, shown: range.len(), total: 3 }, kit().grounds.pane))
            .into_any_element()
    }
}
`;

const FLAT_PAGE = `use gpui::*;

impl CustomSettingsBreadcrumbs for PeersView {
    fn settings_breadcrumbs(&self) -> Vec<SettingsDestination> {
        Vec::new()
    }
}

impl PeersView {
    fn on_key(&mut self, key: &str) {
        match key {
            "left" => {}
            _ => {}
        }
    }

    fn render(&self) -> Div {
        settings_page().child(settings_label_group("Refresh", None, ground, kit()))
    }
}
`;

function workspace() {
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'qol-design-'));
    const root = path.join(temp, 'qol-monorepo');
    fs.mkdirSync(path.join(root, '.git'), { recursive: true });
    fs.mkdirSync(path.join(root, 'libs', 'theme', 'src'), { recursive: true });
    fs.writeFileSync(path.join(root, 'libs', 'theme', 'src', 'lib.rs'), THEME);
    return root;
}

function place(root, relative, content) {
    const file = path.join(root, relative);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    if (content !== undefined) fs.writeFileSync(file, content);
    return file;
}

function write(root, relative, content, existing) {
    const file = place(root, relative, existing);
    const result = spawnSync('node', [HOOK], {
        input: JSON.stringify({ tool_name: 'Write', cwd: root, tool_input: { file_path: file, content } }),
        encoding: 'utf8',
    });
    return { exitCode: result.status, stderr: result.stderr };
}

function edit(root, relative, existing, oldString, newString) {
    const file = place(root, relative, existing);
    const result = spawnSync('node', [HOOK], {
        input: JSON.stringify({
            tool_name: 'Edit',
            cwd: root,
            tool_input: { file_path: file, old_string: oldString, new_string: newString },
        }),
        encoding: 'utf8',
    });
    return { exitCode: result.status, stderr: result.stderr };
}

const SURFACE = 'plugins/fixture/src/ui/panel/view.rs';
const SETTINGS = 'apps/tray/src/settings_surface/platform/native_tools/peers/view.rs';

for (const [label, line, use] of [
    ['a hand animation', 'Animation::new(Duration::from_millis(200))', 'Motion::'],
    ['a hand hover', 'div().hover(|style| style)', 'kit.pointable'],
    ['a hand text size', 'div().text_size(px(13.0))', 'TextStyle::'],
    ['a hand font family', 'div().font_family("Inter")', 'TextStyle::'],
    ['a key spelled as a string', 'kit.hint("enter", "open")', 'qol_gpui::Key'],
    ['a colour literal', 'div().bg(rgb(0x1a1b1e))', 'kit.grounds'],
    ['an off-ladder height', 'div().h(px(44.0))', 'HEIGHT_'],
    ['an off-ladder radius', 'div().rounded(px(5.0))', 'RADIUS_'],
    ['a hand opacity', 'div().opacity(0.5)', 'OPACITY_'],
    ['a hand shadow', 'let shadow = BoxShadow { blur_radius: px(4.0) };', 'SHADOW_'],
    ['a running ellipsis', 'settings_label("Loading peers...", kit())', 'qol_gpui::Busy'],
]) {
    test(`blocks ${label} in a gpui surface and names the replacement`, () => {
        const root = workspace();
        const r = write(root, SURFACE, `use gpui::*;\nfn draw() {\n    ${line};\n}\n`);
        assert.strictEqual(r.exitCode, 2, r.stderr);
        assert.match(r.stderr, /design violation/);
        assert.ok(r.stderr.includes(use), `expected "${use}" in:\n${r.stderr}`);
    });
}

test('blocks a scroller without a tracked scroll handle', () => {
    const root = workspace();
    const r = write(root, SURFACE, `use gpui::*;
fn draw(kit: Kit, rows: Vec<AnyElement>) -> Stateful<Div> {
    div()
        .id("list")
        .overflow_y_scroll()
        .children(rows)
        .child(kit.scroll_cue(ScrollSource::Window { first: 0, shown: 3, total: 3 }, kit.grounds.pane))
}
`);
    assert.strictEqual(r.exitCode, 2, r.stderr);
    assert.match(r.stderr, /tracks 0 scroll handles/);
    assert.ok(r.stderr.includes('SelectionScroll'), r.stderr);
});

test('blocks a full-height column of rows that cannot scroll', () => {
    const root = workspace();
    const r = write(root, SURFACE, `use gpui::*;
fn draw(rail: Vec<AnyElement>) -> Div {
    div()
        .flex()
        .flex_col()
        .h_full()
        .children(rail)
}
`);
    assert.strictEqual(r.exitCode, 2, r.stderr);
    assert.match(r.stderr, /full-height column that cannot scroll/);
});

test('passes a full-height column of rows on the kit scroller', () => {
    const root = workspace();
    const r = write(root, SURFACE, `use gpui::*;
fn draw(kit: Kit, scroll: &SelectionScroll, rail: Vec<AnyElement>) -> Stateful<Div> {
    let children = rail.len();
    div()
        .id("rail")
        .flex()
        .flex_col()
        .h_full()
        .track_scroll(scroll.handle())
        .overflow_y_scroll()
        .children(rail)
        .child(kit.scroll_cue(ScrollSource::Handle { handle: scroll.handle().clone(), children }, kit.grounds.rail))
}
`);
    assert.strictEqual(r.exitCode, 0, r.stderr);
});

test('passes an overlay column that follows a scroller at its painted offset', () => {
    const root = workspace();
    const r = write(root, SURFACE, `use gpui::*;
fn draw(rail_scroll: &SelectionScroll, dots: Vec<AnyElement>) -> Div {
    div()
        .absolute()
        .top(rail_scroll.painted_offset_y())
        .h_full()
        .flex()
        .flex_col()
        .children(dots)
}
`);
    assert.strictEqual(r.exitCode, 0, r.stderr);
});

test('passes a gpui surface built from theme tokens and kit parts', () => {
    const root = workspace();
    const r = write(root, SURFACE, `use gpui::*;
fn draw(kit: Kit) -> Div {
    div()
        .h(px(qol_theme::HEIGHT_CONTROL))
        .h(px(36.0))
        .rounded(px(qol_theme::RADIUS_CONTROL))
        .bg(kit.grounds.pane.bg)
        .text(TextStyle::Label)
        .opacity(qol_theme::OPACITY_REST)
        .child(kit.hint(Key::ENTER, "open"))
        .with_animation("fade", qol_gpui::motion::animation(Motion::FADE), |el, t| el)
}
`);
    assert.strictEqual(r.exitCode, 0, r.stderr);
});

const LOOK_LADDERS = { heights: [28, 36, 52], lists: [32], radii: [6], spaces: [2, 4, 6, 8, 12, 16, 20] };

function lookFindings(relative, source) {
    return oneLookViolations(relative, `use gpui::*;\n${source}\n`, LOOK_LADDERS);
}

const OWN_LOOK = {
    'hidden-colour': [
        'const TAG_INK: u32 = 0x16171a;',
        'const TAG_INK: u32 = 0x16_17_1a;',
        'const TAG_INK: u32 = 0x16171au32;',
        'const SHADE: u32 = 0x0000_0029;',
        'fn draw() { div().bg(rgb(0x1a1b1e)); }',
        'fn draw() { div().bg(rgb(1710878)); }',
        'fn draw() { div().bg(hsla(0.1, 0.5, 0.5, 1.0)); }',
        'fn draw() { div().bg(hsla(\n    .1, 0.5, 0.5, 1.0)); }',
        'fn draw() { div().bg(gpui::white()); }',
        'fn draw() { div().bg(black()); }',
        'fn draw() { let c = Rgba { r: 0.1, g: 0.2, b: 0.3, a: 1.0 }; }',
        'fn draw() { let c = Hsla { h: 0.1, s: 0.2, l: 0.3, a: 1.0 }; }',
        'fn draw() { div().bg(rgb(qol_color::mix_rgb(a, b, 0.6))); }',
        'use qol_color::mix_rgb as blend;',
        'use qol_color::{contrast, scale_rgb};',
    ],
    'text-field': [
        'const CARET_WIDTH: f32 = 2.0;',
        'static TEXT_CARET_COLOR: u32 = 1;',
        'fn draw() { let caret = CaretStyle { width: 2.0 }; }',
    ],
    'kit-part': [
        'fn draw() { div().shadow(qol_gpui::kit::float_shadow(ink)); }',
        'use qol_gpui::kit::raised_shadow;',
        'use qol_theme::SHADOW_FLOAT;',
        'fn draw() { div().border(px(qol_theme::FOCUS_RING_EDGE)); }',
        'use qol_theme::{FOCUS_RING_HALO, LINE};',
    ],
    'space-name': [
        'fn draw() { div().gap(px(8.0)); }',
        'fn draw() { div().gap(px(8.)); }',
        'fn draw() { div().px(gpui::px(12.0)); }',
        'fn draw() { div().mt(\n    px(4.0),\n); }',
        'fn draw() { div().mt(-px(4.0)); }',
        'fn draw() { div().mt(px(-4.0)); }',
        'fn draw() { div().p(px(10.0)); }',
        'fn draw() { div().gap_2(); }',
        'fn draw() { div().py_1p5(); }',
        'fn draw() { div().p_px(); }',
        'fn draw() { div().gap(rems(0.5)); }',
        'const CARD_PAD: f32 = 16.0;',
        'const APP_GAP: f32 = 8.;',
        'const APP_GAP: f32 = 8f32;',
        'const ROW_INSET: Pixels = px(6.0);',
        'const BAND_AIR: gpui::Pixels = gpui::px(6.0);',
    ],
};

for (const [rule, sources] of Object.entries(OWN_LOOK)) {
    test(`one look: ${rule} catches every spelling and names the shared part`, () => {
        for (const source of sources) {
            const found = lookFindings(SURFACE, source);
            assert.deepStrictEqual([...new Set(found.map(f => f.rule))], [rule], source);
            assert.ok(found.every(f => f.line >= 2 && f.use.length > 0), source);
        }
    });

    test(`one look: ${rule} judges the whole file, so an edit that leaves one is denied`, () => {
        const existing = `use gpui::*;\n${sources[0]}\n`;
        const kept = newViolations(SURFACE, existing, `${existing}fn other() {}\n`, workspace());
        assert.strictEqual(kept.filter(v => v.rule === rule).length, 1);
        const gone = newViolations(SURFACE, existing, 'use gpui::*;\nfn other() {}\n', workspace());
        assert.deepStrictEqual(gone.filter(v => v.rule === rule), []);
    });
}

test('one look: an off-ladder spacing constant is judged when it is added, not when it stands', () => {
    const existing = 'use gpui::*;\nconst CARD_AIR: f32 = 22.0;\n';
    assert.deepStrictEqual(newViolations(SURFACE, existing, `${existing}fn other() {}\n`, workspace()), []);
    const added = newViolations(SURFACE, 'use gpui::*;\n', existing, workspace());
    assert.deepStrictEqual(added.map(v => v.rule), ['spacing']);
});

test('one look: passes the owners and code that takes its look from them', () => {
    const passing = [
        ['libs/gpui/src/text_edit/field.rs', 'pub const CARET_WIDTH: f32 = 2.0;'],
        ['libs/gpui/src/kit.rs', 'pub(crate) fn float_shadow(ink: u32) -> Vec<BoxShadow> { shadow(SHADOW_FLOAT, ink) }'],
        [SURFACE, 'fn draw() { kit.floating(div()).gap(px(SPACE_INSET)).bg(rgb(kit.grounds.pane.bg)); }'],
        [SURFACE, 'fn draw() { TextFieldElement::new(field, visible, advance).on(pane).render(); }'],
        [SURFACE, 'fn draw() { let room = width - text_edit::CARET_WIDTH; }'],
        [SURFACE, 'use qol_gpui::text_edit::{TextField, CARET_WIDTH};'],
        [SURFACE, 'fn draw() { div().bg(rgba(0)).p(px(0.0)).left_0().min_w_0().h(px(18.0)); }'],
        [SURFACE, 'fn red(pixel: u32) -> u32 { (pixel & 0x00ff0000) >> 16 }'],
        [SURFACE, 'fn draw() { let ink = theme.black(); }'],
        [SURFACE, 'const PADDING_WIDTH: f32 = 16.0;'],
        [SURFACE, 'const GAP_COUNT: usize = 8;'],
        [SURFACE, 'const MESSAGE: &str = "0x16171a";'],
        [SURFACE, '#[cfg(test)]\nmod tests {\n    const INK: u32 = 0x16171a;\n    const GAP: f32 = 8.0;\n}'],
        ['plugins/fixture/src/ui/platform/macos.rs', 'const MASK: u32 = 0x100000;'],
        ['plugins/fixture/tests/look.rs', 'const INK: u32 = 0x16171a;'],
    ];
    for (const [relative, source] of passing) assert.deepStrictEqual(lookFindings(relative, source), [], source);
    assert.deepStrictEqual(oneLookViolations('libs/usb/src/ids.rs', 'const VENDOR: u32 = 0x16171a;\nconst GAP: f32 = 8.0;', LOOK_LADDERS), []);
});

test('blocks leaf styling and raw palette reads in a core settings page', () => {
    const root = workspace();
    const r = write(root, 'apps/tray/src/settings_surface/platform/native_tools/peers/row.rs', 'fn draw(kit: Kit) { div().bg(kit.palette.surface_raised); }\n');
    assert.strictEqual(r.exitCode, 2, r.stderr);
    assert.match(r.stderr, /styles a leaf with \.bg\(/);
    assert.match(r.stderr, /reads kit\.palette\.surface_raised/);
});

test('blocks a core settings page that skips the shared page structure', () => {
    const root = workspace();
    const r = write(root, SETTINGS, FLAT_PAGE);
    assert.strictEqual(r.exitCode, 2, r.stderr);
    for (const expected of ['settings_list()', 'SettingsGroupHeader::new', 'settings_value_group()', 'settings_hints', 'intent(']) {
        assert.ok(r.stderr.includes(expected), `expected "${expected}" in:\n${r.stderr}`);
    }
});

test('passes a core settings page with list, group headers, values, hints and intents', () => {
    const root = workspace();
    const r = write(root, SETTINGS, COMPLIANT_PAGE);
    assert.strictEqual(r.exitCode, 0, r.stderr);
});

test('passes a core settings page that moves through the shared list keys', () => {
    const root = workspace();
    const page = COMPLIANT_PAGE.replace('match intent(key, None, false) {', 'match ListStep::named(key) {');
    assert.notStrictEqual(page, COMPLIANT_PAGE);
    const r = write(root, SETTINGS, page);
    assert.strictEqual(r.exitCode, 0, r.stderr);
});

const ACTING_PAGE = COMPLIANT_PAGE.replace(
    'impl CustomSettingsBreadcrumbs for PeersView {\n',
    'fn run(action: RowAction) {\n    match action {\n        RowAction::Pair => {}\n    }\n}\n\nimpl CustomSettingsBreadcrumbs for PeersView {\n',
);

test('blocks a core settings page that runs row actions but names none at the row end', () => {
    for (const page of [ACTING_PAGE, ACTING_PAGE.replace(/RowAction::/g, 'Action::')]) {
        const root = workspace();
        const r = write(root, SETTINGS, page);
        assert.strictEqual(r.exitCode, 2, r.stderr);
        assert.match(r.stderr, /runs row actions but names none at the row end/);
        assert.match(r.stderr, /settings_action_word\(id, verb, busy, row, kit\)/);
    }
});

test('passes a core settings page that ends its acting rows in their action word', () => {
    const root = workspace();
    const worded = ACTING_PAGE.replace(
        '.child(settings_value_group())',
        '.child(settings_value_group().child(settings_action_word("pair", "pair", false, ground, kit())))',
    );
    const r = write(root, SETTINGS, worded);
    assert.strictEqual(r.exitCode, 0, r.stderr);
});

const CRUMB_PAGE = COMPLIANT_PAGE.replace(
    'impl CustomSettingsBreadcrumbs for PeersView {\n',
    'impl CustomSettingsBreadcrumbs for PeersView {\n    fn settings_breadcrumbs(&self) -> Vec<SettingsDestination> {\n        match self.level {\n            Level::Main => Vec::new(),\n            Level::Peer => SettingsDestination::new("peer").ok().into_iter().collect(),\n        }\n    }\n',
);

test('blocks a core settings page that opens a deeper level in place of its rows', () => {
    const root = workspace();
    const r = write(root, SETTINGS, CRUMB_PAGE);
    assert.strictEqual(r.exitCode, 2, r.stderr);
    assert.match(r.stderr, /opens a deeper level in place of its own rows/);
    assert.match(r.stderr, /deck::render\(kit, card, DeckFrame/);
});

test('passes a core settings page that draws its deeper level as a deck card', () => {
    const root = workspace();
    const decked = CRUMB_PAGE.replace(
        '            .into_any_element()\n',
        '            .into_any_element();\n        deck::render(kit(), self.card(), self.frame()).into_any_element()\n',
    );
    const r = write(root, SETTINGS, decked);
    assert.strictEqual(r.exitCode, 0, r.stderr);
});

test('passes a core settings page whose breadcrumbs stay empty without a deck', () => {
    const root = workspace();
    const r = write(root, SETTINGS, COMPLIANT_PAGE.replace(
        'impl CustomSettingsBreadcrumbs for PeersView {\n',
        'impl CustomSettingsBreadcrumbs for PeersView {\n    fn settings_breadcrumbs(&self) -> Vec<SettingsDestination> {\n        Vec::new()\n    }\n',
    ));
    assert.strictEqual(r.exitCode, 0, r.stderr);
});

test('blocks a core settings page that hints enter "open" while no row ends in the open part', () => {
    const root = workspace();
    const r = write(root, SETTINGS, COMPLIANT_PAGE.replace('.opens(true)', ''));
    assert.strictEqual(r.exitCode, 2, r.stderr);
    assert.match(r.stderr, /names enter "open" or an Open action but no row it opens ends in the open part/);
    assert.match(r.stderr, /SettingsRow::opens\(true\)/);
});

const OPENING_MODEL = 'apps/tray/src/settings_surface/platform/native_tools/peers/model.rs';
const PEER_ROWS = `pub(super) fn rows() -> Vec<Row> {
    vec![Row::new("macbook", "linked").verb("open")]
}
`;

test('blocks a row model whose Open action row never draws the open part', () => {
    const root = workspace();
    place(root, SETTINGS, 'fn render() -> SettingsRow {\n    SettingsRow::setting("peer", kit())\n}\n');
    const r = write(root, OPENING_MODEL, 'fn rows() -> Vec<Row> {\n    vec![Row::new("Backups", "", Some(Action::OpenBackups)).chip("backups")]\n}\n');
    assert.strictEqual(r.exitCode, 2, r.stderr);
    assert.match(r.stderr, /an Open action/);
});

test('passes a row model that names enter "open" when its view gives the row the open part', () => {
    const root = workspace();
    place(root, SETTINGS, 'fn render(row: &Row) -> SettingsRow {\n    SettingsRow::setting("peer", kit()).opens(row.opens)\n}\n');
    const r = write(root, OPENING_MODEL, PEER_ROWS);
    assert.strictEqual(r.exitCode, 0, r.stderr);
});

test('blocks a row model that names enter "open" when no file beside it draws the open part', () => {
    const root = workspace();
    place(root, SETTINGS, 'fn render() -> SettingsRow {\n    SettingsRow::setting("peer", kit())\n}\n');
    const r = write(root, OPENING_MODEL, PEER_ROWS);
    assert.strictEqual(r.exitCode, 2, r.stderr);
    assert.match(r.stderr, /model\.rs:2 names enter "open"/);
});

test('blocks a settings file that draws the chevron by hand', () => {
    const root = workspace();
    const r = write(root, SETTINGS, 'fn arrow() -> Option<Image> {\n    pictures::chevron(ink, 8, 14)\n}\n');
    assert.strictEqual(r.exitCode, 2, r.stderr);
    assert.match(r.stderr, /draws the open part by hand/);
});

test('lets the components own the open part', () => {
    const root = workspace();
    const r = write(root, 'libs/gpui/src/settings_panel/components/row.rs', 'fn hint() -> SettingsHint {\n    SettingsHint::new(Key::ENTER, "open")\n}\nfn arrow() {\n    pictures::chevron(ink, 8, 14);\n}\n');
    assert.strictEqual(r.exitCode, 0, r.stderr);
});

const LAUNCHING_MODEL = 'apps/tray/src/settings_surface/platform/native_tools/peers/backups.rs';
const BACKUP_ROWS = `pub(super) fn rows() -> Vec<Row> {
    vec![Row::new("2 Nov 2026", "", Some(Action::LaunchBackup(name)))]
}
`;

test('blocks a row model whose Launch action row never draws the launch part', () => {
    const root = workspace();
    place(root, SETTINGS, 'fn render() -> SettingsRow {\n    SettingsRow::setting("backup", kit())\n}\n');
    const r = write(root, LAUNCHING_MODEL, BACKUP_ROWS);
    assert.strictEqual(r.exitCode, 2, r.stderr);
    assert.match(r.stderr, /backups\.rs:2 names a Launch or Visit action but no row it launches ends in the launch part/);
    assert.match(r.stderr, /SettingsRow::launches/);
});

test('passes a row model whose view gives the Launch row the launch part', () => {
    const root = workspace();
    place(root, SETTINGS, 'fn render(row: &Row) -> SettingsRow {\n    SettingsRow::setting("backup", kit()).launches(row.launch.clone())\n}\n');
    const r = write(root, LAUNCHING_MODEL, BACKUP_ROWS);
    assert.strictEqual(r.exitCode, 0, r.stderr);
});

test('blocks a Visit action in a view that draws no launch part', () => {
    const root = workspace();
    const r = write(root, SETTINGS, 'fn render() -> SettingsRow {\n    SettingsRow::setting("github", kit()).on_click(|_| go(Action::VisitGitHub))\n}\n');
    assert.strictEqual(r.exitCode, 2, r.stderr);
    assert.match(r.stderr, /names a Launch or Visit action/);
});

test('blocks a settings file that ends a row in a mark other than the chevron', () => {
    const marks = [
        ['pictures::open_outside(ink, 14)', 'pictures::open_outside'],
        ['icon(Icon::Enter, 14.0, ink)', 'Icon::Enter'],
        ['icon(Icon::Copy, 14.0, ink)', 'Icon::Copy'],
        ['icon(Icon::Reveal, 14.0, ink)', 'Icon::Reveal'],
        ['settings_action_mark(id, mark, busy, row, kit)', 'settings_action_mark'],
        ['settings_copy_mark(id, copied, row, kit)', 'settings_copy_mark'],
    ];
    for (const [call, name] of marks) {
        const root = workspace();
        const r = write(root, SETTINGS, `fn ending() {\n    ${call};\n}\n`);
        assert.strictEqual(r.exitCode, 2, `${name}: ${r.stderr}`);
        assert.ok(r.stderr.includes(`ends a settings row in a mark other than the chevron (${name})`), r.stderr);
        assert.match(r.stderr, /a row that acts right here ends in its action word/);
    }
});

test('blocks a question asked in the hint bar anywhere in the repo', () => {
    const cases = [
        [SETTINGS, 'fn hints() -> CustomHints {\n    CustomHints {\n        question: Some("Save changes?".into()),\n        left: Vec::new(),\n        right: Vec::new(),\n    }\n}\n', 'through CustomHints'],
        ['libs/gpui/src/settings_panel/navigation.rs', 'pub struct CustomHints {\n    pub question: Option<SharedString>,\n    pub left: Vec<SettingsHint>,\n}\n', 'through CustomHints'],
        ['tools/fixture/src/lib.rs', 'fn hints() -> CustomHints {\n    CustomHints { left, question: None, right }\n}\n', 'through CustomHints'],
        [SURFACE, 'fn bar() {\n    SettingsHintBar::new(kit)\n        .left(left)\n        .question(text)\n        .right(right);\n}\n', 'through SettingsHintBar::question'],
    ];
    for (const [relative, content, how] of cases) {
        const root = workspace();
        const r = write(root, relative, content);
        assert.strictEqual(r.exitCode, 2, `${relative}: ${r.stderr}`);
        assert.ok(r.stderr.includes(`asks a question in the hint bar ${how}`), r.stderr);
        assert.match(r.stderr, /SettingsQuestion::new\(title, colophon\)/);
    }
});

test('a question card and a form\'s own question pass', () => {
    const root = workspace();
    const card = write(root, SETTINGS, 'fn hints(question: &SettingsQuestion<Answer>) -> CustomHints {\n    let asked = form.question();\n    CustomHints { left: question.hints().left, right: Vec::new() }\n}\n');
    assert.strictEqual(card.exitCode, 0, card.stderr);
    const bar = write(root, SURFACE, 'fn bar() {\n    SettingsHintBar::new(kit).left(left);\n    let asked = form.question();\n}\n');
    assert.strictEqual(bar.exitCode, 0, bar.stderr);
});

test('blocks a settings file that states a row fact as loose text', () => {
    const root = workspace();
    const r = write(root, SETTINGS, 'fn fact() {\n    settings_value_text("Not connected", tone, row, kit);\n}\n');
    assert.strictEqual(r.exitCode, 2, r.stderr);
    assert.match(r.stderr, /states a settings row's fact as loose text/);
    assert.match(r.stderr, /settings_tag\(text, tone, row, kit\)/);
});

test('a row fact drawn as a tag passes, and the editable value cell keeps its text', () => {
    const root = workspace();
    const tag = write(root, SETTINGS, 'fn fact() {\n    settings_tag("Not connected", tone, row, kit);\n}\n');
    assert.strictEqual(tag.exitCode, 0, tag.stderr);
    const cell = write(root, 'libs/gpui/src/settings_panel/view/mod.rs', 'fn cell() {\n    settings_value_text(value, tone, row, kit);\n}\n');
    assert.strictEqual(cell.exitCode, 0, cell.stderr);
});

test('the components may not end a row in another mark either', () => {
    const root = workspace();
    const r = write(root, 'libs/gpui/src/settings_panel/components/launch.rs', 'fn mark() {\n    pictures::open_outside(ink, 14);\n}\n');
    assert.strictEqual(r.exitCode, 2, r.stderr);
    assert.match(r.stderr, /ends a settings row in a mark other than the chevron/);
});

test('a surface outside settings keeps its reveal and copy marks', () => {
    const root = workspace();
    const r = write(root, 'plugins/launcher/src/ui/files.rs', 'fn glyph() -> Icon {\n    Icon::Reveal\n}\n');
    assert.doesNotMatch(r.stderr, /ends a settings row/);
});

test('reads the code after an out-of-line test module declaration', () => {
    const root = workspace();
    const r = write(root, SETTINGS, '#[cfg(test)]\nmod tests;\n\nfn hint() -> SettingsHint {\n    SettingsHint::new(Key::ENTER, "open")\n}\n');
    assert.strictEqual(r.exitCode, 2, r.stderr);
    assert.match(r.stderr, /names enter "open"/);
});

test('does not block an unrelated edit to a file with existing design debt', () => {
    const root = workspace();
    const r = edit(root, SETTINGS, FLAT_PAGE, 'Vec::new()', 'vec![]');
    assert.strictEqual(r.exitCode, 0, r.stderr);
});

test('blocks an edit that adds a second copy of existing debt', () => {
    const root = workspace();
    const existing = 'use gpui::*;\nfn draw() {\n    div().hover(|s| s);\n}\n';
    const r = edit(root, SURFACE, existing, '    div().hover(|s| s);\n', '    div().hover(|s| s);\n    div().hover(|s| s);\n');
    assert.strictEqual(r.exitCode, 2, r.stderr);
});

test('ignores Rust tests and files outside the gpui surface roots', () => {
    const root = workspace();
    assert.strictEqual(write(root, 'plugins/fixture/src/ui/view_tests.rs', 'fn t() { div().hover(|s| s); }\n').exitCode, 0);
    assert.strictEqual(write(root, 'plugins/fixture/tests/view.rs', 'fn t() { div().hover(|s| s); }\n').exitCode, 0);
    assert.strictEqual(write(root, 'libs/peers/src/lib.rs', 'fn t() { div().hover(|s| s); }\n').exitCode, 0);
});

for (const [label, css, use] of [
    ['a hex colour', '.peer { color: #e0ac3f; }', 'var(--'],
    ['an rgba literal', '.peer { background: rgba(0, 0, 0, 0.4); }', 'rgba(var(--accent-rgb), a)'],
    ['a literal font size', '.peer {\n    font-size: 13px;\n}', 'var(--qol-text-'],
    ['a literal font family', '.peer {\n    font-family: "Inter", sans-serif;\n}', 'var(--font-sans)'],
    ['a literal transition time', '.peer {\n    transition: opacity 180ms ease;\n}', 'var(--qol-motion-'],
    ['a literal shadow', '.peer {\n    box-shadow: 0 2px 4px var(--shadow);\n}', 'var(--qol-shadow-float)'],
    ['a coloured side line', '.peer {\n    border-left: 3px solid var(--accent);\n}', 'never a coloured side line'],
]) {
    test(`blocks ${label} in web settings CSS`, () => {
        const root = workspace();
        const r = write(root, 'apps/tray/ui/styles/linked-computers.css', `${css}\n`);
        assert.strictEqual(r.exitCode, 2, r.stderr);
        assert.ok(r.stderr.includes(use), `expected "${use}" in:\n${r.stderr}`);
    });
}

test('passes web settings CSS built from tokens', () => {
    const root = workspace();
    const r = write(root, 'apps/tray/ui/styles/linked-computers.css', `.peer {
    color: var(--text-muted);
    background: rgba(var(--accent-rgb), 0.08);
    font-size: var(--qol-text-detail-size);
    font-family: var(--font-mono);
    transition: opacity var(--qol-motion-quick) ease;
    box-shadow: var(--qol-shadow-raised);
}
`);
    assert.strictEqual(r.exitCode, 0, r.stderr);
});

test('blocks bare prose, h3 headings and static inline styles in a web settings view', () => {
    const root = workspace();
    const r = write(root, 'apps/tray/ui/views/peers/view.js', [
        'export const View = () => html`<div>',
        '    <p>Linked</p>',
        '    <h3>Pairing requests</h3>',
        '    <p class="peer-id" style="overflow-wrap:anywhere">${id}</p>',
        '</div>`;',
        '',
    ].join('\n'));
    assert.strictEqual(r.exitCode, 2, r.stderr);
    assert.match(r.stderr, /a bare <p>/);
    assert.match(r.stderr, /an <h3> heading/);
    assert.match(r.stderr, /style="overflow-wrap:anywhere"/);
    assert.match(r.stderr, /section-header/);
});

test('passes a web settings view built from sections, classed parts and dynamic styles', () => {
    const root = workspace();
    const r = write(root, 'apps/tray/ui/views/peers/view.js', [
        'export const View = () => html`<section class="peers-section">',
        '    <div class="section-header"><h2>Linked computers</h2></div>',
        '    <p class="peers-empty">No linked computers yet.</p>',
        '    <div class="thumb" style="left:${x}px"></div>',
        '</section>`;',
        '',
    ].join('\n'));
    assert.strictEqual(r.exitCode, 0, r.stderr);
});

test('the design bypass marker lets one edit through and is consumed', () => {
    const root = workspace();
    const marker = path.join(root, '.claude', 'bypass-qol-design');
    fs.mkdirSync(path.dirname(marker), { recursive: true });
    fs.writeFileSync(marker, '');
    const first = write(root, SURFACE, 'fn draw() { div().hover(|s| s); }\n');
    assert.strictEqual(first.exitCode, 0, first.stderr);
    assert.strictEqual(fs.existsSync(marker), false);
    const second = write(root, SURFACE, 'fn draw() { div().hover(|s| s); }\n');
    assert.strictEqual(second.exitCode, 2, second.stderr);
});

test('the scan command passes a compliant page and flags a non-compliant one', () => {
    const root = workspace();
    place(root, SETTINGS, COMPLIANT_PAGE);
    const clean = spawnSync('node', [GUARD, root, 'apps/tray/src'], { encoding: 'utf8' });
    assert.strictEqual(clean.status, 0, clean.stdout);
    assert.match(clean.stdout, /1 files scanned, 1 pass, 0 flagged/);

    place(root, 'apps/tray/src/settings_surface/platform/native_tools/flat/view.rs', FLAT_PAGE);
    const flagged = spawnSync('node', [GUARD, root, 'apps/tray/src'], { encoding: 'utf8' });
    assert.strictEqual(flagged.status, 1, flagged.stdout);
    assert.match(flagged.stdout, /FLAG apps\/tray\/src\/settings_surface\/platform\/native_tools\/flat\/view\.rs/);
    assert.match(flagged.stdout, /2 files scanned, 1 pass, 1 flagged/);
});

const sliderFindings = (relative, content) =>
    designViolations(relative, content, null).filter(violation => violation.rule === 'slider');

const HAND_SLIDERS = {
    'one expression': 'fn f(event: &MouseMoveEvent, bounds: Bounds<Pixels>) -> f32 { (event.position.x - bounds.left()) / bounds.size.width }',
    'split over lines': 'fn f(event: &MouseMoveEvent, area: Bounds<Pixels>) -> f32 {\n    let dx = event.position.x - area.origin.x;\n    let fraction = dx / area.size.width;\n    fraction.clamp(0.0, 1.0)\n}',
    'f64 conversion': 'fn f(x: Pixels, b: Bounds<Pixels>) -> f64 { ((x - b.left()).to_f64() / b.size.width.to_f64()).clamp(0.0, 1.0) }',
    'a width constant': 'const TRACK_WIDTH: f32 = 120.0;\nfn f(pos: Point<Pixels>, b: Bounds<Pixels>) -> f32 { f32::from(pos.x - b.left()) / TRACK_WIDTH }',
    'the canvas helper': 'fn f(pos: Point<Pixels>, b: Bounds<Pixels>) -> Option<f32> { Some(qol_gpui::canvas::to_normalized(b, pos)?.x.clamp(0.0, 1.0)) }',
    'a width local': 'fn f(pos: Point<Pixels>, b: Bounds<Pixels>) -> f32 {\n    let w = b.size.width;\n    let x = pos.x - b.left();\n    x / w\n}',
    'a method on the view': 'impl View {\n    fn on_move(&mut self, event: &MouseMoveEvent, cx: &mut Context<Self>) {\n        let Some(track) = self.track else { return };\n        self.value = ((event.position.x - track.left()) / track.size.width).clamp(0.0, 1.0);\n        cx.notify();\n    }\n}',
};

test('blocks every way of turning a pointer into a fraction of a track outside the shared slider', () => {
    for (const [name, source] of Object.entries(HAND_SLIDERS)) {
        const found = sliderFindings(SURFACE, source);
        assert.strictEqual(found.length, 1, name);
        assert.match(found[0].what, /turns a pointer into a fraction of a track/, name);
        assert.match(found[0].use, /CompactSlider::render\(CompactField/, name);
        assert.deepStrictEqual(sliderFindings('libs/gpui/src/settings_panel/number_slider/track.rs', source), [], name);
    }
});

test('blocks the slider drag drawn under another look and passes it under SliderField', () => {
    const drag = 'compact_track(cx, 0, ("t", 0), slot, slider, |_, _, _, _| {}, |_, _| {})';
    const own = `fn render(&self, cx: &mut Context<Self>) -> Div {\n    div().child(my_bar(self.fraction)).child(${drag})\n}`;
    const found = sliderFindings(SURFACE, own);
    assert.strictEqual(found.length, 1);
    assert.match(found[0].what, /drives the slider drag \(compact_track\)/);
    for (const hook of ['slider_track(', 'slider_drag_track(']) {
        assert.strictEqual(sliderFindings(SURFACE, own.replace('compact_track(', hook)).length, 1, hook);
    }
    const shared = `fn render(&self, cx: &mut Context<Self>) -> Div {\n    self.slider.compact(SliderField { key: 0, number, edit: None, dragging: false, unit: None, zero: None }, |e| e.child(${drag}), row, kit)\n}`;
    assert.deepStrictEqual(sliderFindings(SURFACE, shared), []);
    assert.deepStrictEqual(sliderFindings(SURFACE, 'pub fn compact_track<V>(cx: &mut Context<V>) -> Div { div() }'), []);
});

test('passes two-axis canvas maps, progress bars and test code', () => {
    const sources = [
        'fn to_canvas(pos: Point<Pixels>, b: Bounds<Pixels>) -> Point<f32> {\n    point((pos.x - b.origin.x) / b.size.width, (pos.y - b.origin.y) / b.size.height)\n}',
        'fn progress(fraction: f32) -> Div { div().w_full().child(div().w(relative(fraction))) }',
        'fn row(x: Pixels, b: Bounds<Pixels>) -> usize { 0 }\n#[cfg(test)]\nmod tests {\n    fn f(x: Pixels, b: Bounds<Pixels>) -> f32 { f32::from(x - b.left()) / f32::from(b.size.width) }\n}',
        '// fn f(x: Pixels, b: Bounds<Pixels>) -> f32 { f32::from(x - b.left()) / f32::from(b.size.width) }\nfn g() {}',
    ];
    for (const source of sources) assert.deepStrictEqual(sliderFindings(SURFACE, source), [], source);
});

test('any edit that leaves a hand slider in the file fails, since the rule judges the whole file', () => {
    const existing = HAND_SLIDERS['one expression'];
    assert.strictEqual(newViolations(SURFACE, existing, `${existing}\nfn other() {}`, null).filter(v => v.rule === 'slider').length, 1);
    const second = `${existing}\nfn g(x: Pixels, t: Bounds<Pixels>) -> f32 { f32::from(x - t.left()) / f32::from(t.size.width) }`;
    assert.strictEqual(newViolations(SURFACE, existing, second, null).filter(v => v.rule === 'slider').length, 2);
    assert.deepStrictEqual(newViolations(SURFACE, existing, 'fn other() {}', null).filter(v => v.rule === 'slider'), []);
});

test('the edit hook refuses a new hand slider in a plugin surface', () => {
    const root = workspace();
    const r = write(root, SURFACE, `${HAND_SLIDERS['a method on the view']}\n`);
    assert.strictEqual(r.exitCode, 2, r.stderr);
    assert.match(r.stderr, /a slider of its own/);
});
