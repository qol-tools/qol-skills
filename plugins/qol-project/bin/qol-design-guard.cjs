#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const serde = require('./rust-serde.cjs');
const wheel = require('./wheel-steps.cjs');
const look = require('./one-look.cjs');
const hints = require('./hint-word.cjs');
const live = require('./live-hint.cjs');
const lifts = require('./click-lift.cjs');
const hands = require('./click-hand.cjs');
const hover = require('./hover-words.cjs');
const types = require('./type-pointer.cjs');
const carets = require('./type-caret.cjs');
const selects = require('./type-select.cjs');
const keys = require('./type-keys.cjs');
const lists = require('./list-keys.cjs');
const escapes = require('./escape-back.cjs');
const units = require('./plain-units.cjs');
const nothing = require('./no-match.cjs');
const failures = require('./could-not.cjs');
const presses = require('./press-fails.cjs');
const empties = require('./empty-list.cjs');
const letters = require('./tile-letters.cjs');
const switches = require('./switch-first.cjs');

const SURFACE_ROOT = /^(libs[/]gpui[/]src|apps[/]tray[/]src|plugins[/][^/]+[/]src)[/]/;
const SETTINGS_SCOPE = [
    'libs/gpui/src/settings_panel/',
    'libs/gpui/src/gamepad/',
    'libs/gpui/src/kit.rs',
    'libs/gpui/src/hint_bar.rs',
    'libs/gpui/src/deck.rs',
    'apps/tray/src/settings_surface/',
];
const RECIPE_OWNERS = [
    'libs/gpui/src/kit.rs',
    'libs/gpui/src/deck.rs',
    'libs/gpui/src/hint_bar.rs',
    'libs/gpui/src/gamepad/',
    'libs/gpui/src/settings_panel/components/',
];
const KIT = 'libs/gpui/src/kit.rs';
const COMPONENTS = 'libs/gpui/src/settings_panel/components/';
const MOTION_OWNER = 'libs/gpui/src/motion.rs';
const TEXT_OWNERS = ['libs/gpui/src/text.rs', 'libs/gpui/src/pictures/', 'libs/gpui/src/gamepad/diagram/'];
const HEADING_OWNERS = [KIT, 'libs/gpui/src/settings_panel/components/mod.rs', 'plugins/launcher/src/ui/view.rs'];
const FOCUS_OWNER = 'libs/gpui/src/settings_panel/view/mod.rs';
const BUSY_OWNER = 'libs/gpui/src/settings_panel/components/mod.rs';
const SETTINGS_PAGES = 'apps/tray/src/settings_surface/';
const SHIPPED_FONTS = [
    'libs/gpui/assets/fonts/IBMPlexSans-Regular.ttf',
    'libs/gpui/assets/fonts/IBMPlexMono-Regular.ttf',
    'libs/gpui/assets/fonts/SairaSemiCondensed-SemiBold.ttf',
];

const HAND_MOTION = ['Animation::new(', '.with_easing(', 'ease_out_quint', 'ease_in_out'];
const TEXT_METHODS = ['.text_size(', '.font_weight(', '.font_family(', '.line_height('];
const HINT_CALLS = ['.hint("', '.keycap("', 'SettingsHint::new("', 'HintDescriptor::new("', 'HintDescriptor::pinned("'];
const NOT_DRAWN = ['eprintln!', 'println!', 'probe(', 'log::', 'tracing::', 'anyhow!', 'bail!'];
const LOGGED = ['log::', 'println!(', 'eprintln!(', 'probe!(', 'bail!(', 'anyhow!(', 'panic!(', 'assert'];
const HEIGHT_METHODS = ['h', 'min_h', 'max_h', 'size'];
const RADIUS_METHODS = ['rounded', 'rounded_t', 'rounded_b', 'rounded_l', 'rounded_r', 'rounded_tl', 'rounded_tr', 'rounded_bl', 'rounded_br'];
const LEAF_METHODS = ['.text_size(', '.text_color(', '.font_weight(', '.font_family(', '.bg(', '.border(', '.border_color(', '.rounded(', '.shadow('];
const PALETTE_PREFIXES = ['kit.palette.', 'kit().palette', 'shared.palette.'];
const SEMANTIC_HUES = new Set(['success', 'info', 'warning', 'warning_ink', 'danger', 'danger_ink', 'accent_ink']);
const SIDE_LINES = ['.border_l(', '.border_r(', '.rounded_l(px(qol_theme::RADIUS_TONE', 'SPACE_MARK'];
const SURFACE_HEIGHT_FLOOR = 28;
const DEPTH_NEEDLES = [
    ['css_rgba_milli(', 'a hand see-through strength', 'qol_theme::translucent(colour, Alpha::*)'],
    ['<< 8) |', 'a hand alpha byte', 'qol_theme::translucent(colour, Alpha::*)'],
    ['fn alpha(', 'its own alpha helper', 'qol_theme::Alpha'],
    ['fn glow(', 'a glow', 'kit.live_dot or a ground'],
    ['.border_2()', 'a 2 px line', 'px(qol_theme::LINE)'],
    ['.border_4()', 'a 4 px line', 'px(qol_theme::LINE)'],
    ['.border_8()', 'an 8 px line', 'px(qol_theme::LINE)'],
];
const OPENING_VERB = /(,\s*|Some\(\s*|\.verb\(\s*|=>\s*)("open"|Word::OPEN\b)|\b(Action|Enter|RowAction)::Open[A-Z(]/;
const OPENING_PART = '.opens(';
const OPENING_USE = 'SettingsRow::opens(true) on the row that enter opens (or settings_block_header(.., opens, ..) on a block row): the kit then draws the open part, the chevron, as its last part';
const LAUNCHING_ACTION = /\b(Action|Enter|RowAction)::(Launch|Visit)[A-Z(]/;
const LAUNCHING_PART = '.launches(';
const LAUNCHING_USE = 'SettingsRow::launches(Some(Launch::file(name, app))) on a row whose enter opens a file in another app, or Launch::link(host) for a web page: the kit then draws the launch part, the file tag and the chevron';
const FACT_OWNERS = [COMPONENTS, 'libs/gpui/src/settings_panel/view/mod.rs', 'libs/gpui/src/settings_panel/view/display_layout_card.rs'];
const FACT_USE = 'settings_tag(text, tone, row, kit) placed just left of the switch or the chevron (settings_tagged_label_group(label, tags, description, row, kit) puts it there): a row states its picked value, status or count as a tag, never as loose text';
const ROW_MARKS = ['Icon::Enter', 'Icon::Copy', 'Icon::Reveal', 'pictures::open_outside(', 'settings_action_mark(', 'settings_copy_mark('];
const ENDING_USE = 'nothing: the chevron is the only mark a settings row ends in, drawn by SettingsRow::opens(true) or SettingsRow::launches(..) when enter opens a page, a list or another app; a row that acts right here ends in its action word, settings_action_word(id, verb, busy, row, kit), the verb the hint bar names for enter';
const ACTION_WORD = /\b(Row)?Action::[A-Z]/;
const ACTION_WORD_USE = 'settings_action_word(id, verb, busy, row, kit) at the end of every row whose enter acts right here, with the verb the hint bar names for it, so the row says what enter does';
const FOOTER_QUESTION_USE = 'SettingsQuestion::new(title, colophon).answer(SettingsAnswer::new(action, label, detail, verb)) pushed as a settings card one level deeper, its title in the trail and its answers as rows (SettingsQuestion::save_changes or ::blocked when a changed card is left): the hint bar only lists keys';
const SLIDER_OWNER = 'libs/gpui/src/settings_panel/number_slider/';
const SLIDER_USE = 'qol_gpui::settings_panel::number_slider: CompactSlider::render(CompactField::new(id, at, number), slider, change, cx), the one slider, which drags, types and steps the same way in every window and reports only previews and commits; typing is on unless CompactField::typing(false), and a look it lacks becomes a CompactField option there';
const SLIDER_DRAG = /(?<!\bfn\s+)\b(compact_track|slider_track|slider_drag_track)\s*\(/g;
const SLIDER_LEFT_EDGE = /\.left\(\)|\borigin\.x\b/;
const SLIDER_DIVIDES = /[\w)\]]\s*\/\s*[\w(]/;
const SLIDER_SECOND_AXIS = /\.top\(\)|\borigin\.y\b|size\.height|height\(\)/;
const TREE_RULES = new Set(['slider', ...look.TREE_RULES, ...hints.TREE_RULES, ...live.TREE_RULES, ...lifts.TREE_RULES, ...hands.TREE_RULES, ...hover.TREE_RULES, ...types.TREE_RULES, ...carets.TREE_RULES, ...selects.TREE_RULES, ...keys.TREE_RULES, ...lists.TREE_RULES, ...escapes.TREE_RULES, ...units.TREE_RULES, ...nothing.TREE_RULES, ...failures.TREE_RULES, ...presses.TREE_RULES, ...empties.TREE_RULES, ...letters.TREE_RULES, ...switches.TREE_RULES]);
const LINE_COMMENT = '/'.repeat(2);

const WEB_ROOT = /^(apps[/]tray[/]ui|plugins[/][^/]+[/]ui)[/]/;
const WEB_VIEWS = 'apps/tray/ui/views/';
const WEB_DEV = 'apps/tray/ui/views/dev/';
const WEB_TOKEN_OWNERS = ['apps/tray/ui/styles/theme-tokens.css', 'apps/tray/ui/styles/generated-theme-tokens.css'];
const SCANNED_EXTENSIONS = new Set(['.rs', '.js', '.mjs', '.css']);
const LIST_CHILDREN = /^\.children\(([a-z_][a-z0-9_]*|[^()]*\.(iter|into_iter)\(\).*)\)?[,;)]*$/;
const SCROLLED_CHAIN = /\.overflow_y_scroll\(\)|\.overflow_scroll\(\)|\.visible_range\(|_scroll\.handle\(\)\.offset\(\)|_scroll\.painted_offset_y\(\)/;

const themeCache = new Map();
const fontCache = new Map();

function compact(line) {
    return line.replace(/\s+/g, '');
}

function startsWithAny(relative, prefixes) {
    return prefixes.some(prefix => relative.startsWith(prefix));
}

function inSettingsScope(relative) {
    return startsWithAny(relative, SETTINGS_SCOPE);
}

function isCommentLine(line) {
    return line.trim().startsWith(LINE_COMMENT);
}

function beforeTests(content) {
    return serde.blankSpans(content, serde.testSpans(serde.lexRust(content).skeleton));
}

function lineOf(content, index) {
    return content.slice(0, index).split('\n').length;
}

function pxArguments(compactLine, method) {
    const needle = `.${method}(px(`;
    const found = [];
    let rest = compactLine;
    for (;;) {
        const at = rest.indexOf(needle);
        if (at < 0) break;
        rest = rest.slice(at + needle.length);
        const end = rest.indexOf('))');
        if (end < 0) break;
        const text = rest.slice(0, end);
        if (/^-?\d+(\.\d+)?$/.test(text)) found.push(Number(text));
    }
    return found;
}

function stringLiterals(line) {
    const found = [];
    let rest = line;
    for (;;) {
        const start = rest.indexOf('"');
        if (start < 0) break;
        const after = rest.slice(start + 1);
        let end = -1;
        for (let i = 0; i < after.length; i++) {
            if (after[i] === '\\') {
                i++;
                continue;
            }
            if (after[i] === '"') {
                end = i;
                break;
            }
        }
        if (end < 0) break;
        found.push(after.slice(0, end));
        rest = after.slice(end + 1);
    }
    return found;
}

function decodeEscapes(literal) {
    return literal.replace(/\\u\{([0-9a-fA-F]+)\}/g, (_, hex) => {
        try {
            return String.fromCodePoint(parseInt(hex, 16));
        } catch {
            return '';
        }
    });
}

function runningEllipsis(literal) {
    if (!(literal.endsWith('…') || literal.endsWith('...'))) return false;
    const text = literal.replace(/^[^\p{L}]+/u, '');
    const first = text.split(/\s+/)[0] || '';
    return first.toLowerCase().replace(/[.…]+$/, '').endsWith('ing');
}

function readTheme(root) {
    if (themeCache.has(root)) return themeCache.get(root);
    let ladders = null;
    try {
        const source = fs.readFileSync(path.join(root, 'libs/theme/src/lib.rs'), 'utf8');
        const scalars = new Map();
        for (const match of source.matchAll(/pub const ([A-Z_]+): f32 = ([^;]+);/g)) {
            const value = Number(match[2]);
            scalars.set(match[1], Number.isFinite(value) ? value : scalars.get(match[2].trim()));
        }
        const array = name => {
            const match = new RegExp(`pub const ${name}: \\[f32; \\d+\\] = \\[([^\\]]*)\\]`).exec(source);
            if (!match) return null;
            return match[1].split(',').map(item => item.trim()).filter(Boolean)
                .map(item => (Number.isFinite(Number(item)) ? Number(item) : scalars.get(item)));
        };
        const heights = array('HEIGHT_LADDER');
        const entries = array('LIST_ENTRY_HEIGHTS');
        const spaces = array('SPACE_LADDER');
        const radii = array('RADIUS_LADDER');
        if (heights && entries && spaces && radii) {
            ladders = { heights: [...heights, ...entries], spaces, radii };
        }
    } catch {
        ladders = null;
    }
    themeCache.set(root, ladders);
    return ladders;
}

function cmapCoverage(buffer) {
    const tables = buffer.readUInt16BE(4);
    let cmap = -1;
    for (let i = 0; i < tables; i++) {
        const entry = 12 + i * 16;
        if (buffer.toString('ascii', entry, entry + 4) === 'cmap') cmap = buffer.readUInt32BE(entry + 8);
    }
    if (cmap < 0) return [];
    const count = buffer.readUInt16BE(cmap + 2);
    const ranges = [];
    for (let i = 0; i < count; i++) {
        const record = cmap + 4 + i * 8;
        const table = cmap + buffer.readUInt32BE(record + 4);
        const format = buffer.readUInt16BE(table);
        if (format === 12) {
            const groups = buffer.readUInt32BE(table + 12);
            for (let g = 0; g < groups; g++) {
                const at = table + 16 + g * 12;
                ranges.push([buffer.readUInt32BE(at), buffer.readUInt32BE(at + 4)]);
            }
        } else if (format === 4) {
            const segments = buffer.readUInt16BE(table + 6) / 2;
            const ends = table + 14;
            const starts = ends + segments * 2 + 2;
            const deltas = starts + segments * 2;
            const offsets = deltas + segments * 2;
            for (let s = 0; s < segments; s++) {
                const start = buffer.readUInt16BE(starts + s * 2);
                const end = buffer.readUInt16BE(ends + s * 2);
                if (start === 0xffff) continue;
                const offset = buffer.readUInt16BE(offsets + s * 2);
                if (offset === 0) {
                    ranges.push([start, end]);
                    continue;
                }
                for (let code = start; code <= end; code++) {
                    const glyphAt = offsets + s * 2 + offset + (code - start) * 2;
                    if (buffer.readUInt16BE(glyphAt) !== 0) ranges.push([code, code]);
                }
            }
        }
    }
    return ranges;
}

function readFonts(root) {
    if (fontCache.has(root)) return fontCache.get(root);
    let ranges = [];
    try {
        for (const font of SHIPPED_FONTS) ranges.push(...cmapCoverage(fs.readFileSync(path.join(root, font))));
    } catch {
        ranges = null;
    }
    fontCache.set(root, ranges);
    return ranges;
}

function covered(ranges, character) {
    const code = character.codePointAt(0);
    return ranges.some(([start, end]) => code >= start && code <= end);
}

function builderAround(lines, at) {
    let start = at;
    for (let i = at; i >= 0; i--) {
        if (lines[i].includes('div()')) {
            start = i;
            break;
        }
    }
    let end = at;
    for (let i = at; i < lines.length; i++) {
        if (lines[i].includes('.child') || lines[i].endsWith(';')) {
            end = i;
            break;
        }
    }
    return lines.slice(start, end + 1).join('');
}

function literalOpacity(argument) {
    const match = /^\s*(\d+(?:\.\d*)?)\s*(.*)$/.exec(argument);
    if (!match) return false;
    const rest = match[2].trim();
    if (!rest) return Number(match[1]) !== 0 && Number(match[1]) !== 1;
    return rest.startsWith('*');
}

function fnBodies(body, predicate) {
    const found = [];
    for (const match of body.matchAll(/fn ([A-Za-z0-9_]+)/g)) {
        if (!predicate(match[1])) continue;
        const rest = body.slice(match.index + 3);
        const end = rest.indexOf('\n}\n');
        found.push({ name: match[1], index: match.index, rest, body: rest.slice(0, end < 0 ? rest.length : end) });
    }
    return found;
}

function lineRules(relative, line, flat, next, add) {
    const comment = isCommentLine(line);
    if (relative !== MOTION_OWNER) {
        for (const pattern of HAND_MOTION) {
            let at = line.indexOf(pattern);
            while (at >= 0) {
                if (!/[A-Za-z0-9_]/.test(line[at - 1] || '')) {
                    add('motion', `writes ${pattern}`, 'qol_gpui::motion::animation(Motion::QUICK | SETTLE | TRAVEL | FADE | LOOP), or motion::after_hold(Motion::*, hold) when it holds first');
                    break;
                }
                at = line.indexOf(pattern, at + 1);
            }
        }
    }
    if (!startsWithAny(relative, TEXT_OWNERS)) {
        for (const method of TEXT_METHODS) {
            if (line.includes(method)) add('text-style', `sets ${method}`, '.text(TextStyle::…), a text style of qol_theme::TextStyle');
        }
    }
    for (const call of HINT_CALLS) {
        if (flat.includes(call.slice(0, -1)) && (flat + next).includes(call)) {
            add('hint-key', `spells a key as ${call}`, 'a qol_gpui::Key such as Key::ENTER or Key::UP_DOWN');
        }
    }
    if (!comment && !LOGGED.some(marker => flat.includes(marker))) {
        for (const literal of stringLiterals(line)) {
            if (runningEllipsis(literal)) {
                add('progress', `draws "${literal}"`, 'qol_gpui::Busy through settings_busy_message or settings_action_spinner; text never ends in an ellipsis');
            }
        }
    }
    for (const method of SIDE_LINES) {
        if (flat.includes(method)) add('side-line', `uses ${method}`, 'a ground and a status dot (law 6: state is a ground, never a line)');
    }
}

function ladderRules(flat, ladders, add) {
    for (const method of HEIGHT_METHODS) {
        for (const value of pxArguments(flat, method)) {
            if (value >= SURFACE_HEIGHT_FLOOR && !ladders.heights.includes(value)) {
                add('height-ladder', `sets ${method} to ${value}`, `px(qol_theme::HEIGHT_*), the ladder ${JSON.stringify(ladders.heights)}`);
            }
        }
    }
    for (const method of RADIUS_METHODS) {
        for (const value of pxArguments(flat, method)) {
            if (!ladders.radii.includes(value)) {
                add('radius-ladder', `rounds by ${value}`, `px(qol_theme::RADIUS_*), the ladder ${JSON.stringify(ladders.radii)}`);
            }
        }
    }
}

function settingsScopeRules(relative, flat, add) {
    if (!startsWithAny(relative, RECIPE_OWNERS)) {
        for (const method of LEAF_METHODS) {
            if (flat.includes(method)) {
                add('compose', `styles a leaf with ${method}`, 'a settings_panel::components recipe (settings_label_group, settings_value_text, SettingsRow, SettingsGroupHeader, …) or a kit part');
            }
        }
    }
    if (relative !== KIT && !relative.startsWith(COMPONENTS)) {
        for (const prefix of PALETTE_PREFIXES) {
            let at = flat.indexOf(prefix);
            while (at >= 0) {
                const field = flat.slice(at + prefix.length).replace(/^\./, '').match(/^[A-Za-z0-9_]*/)[0];
                if (!SEMANTIC_HUES.has(field)) {
                    add('palette', `reads ${prefix}${field}`, 'kit.grounds.*, kit.washes.*, a kit recipe or a semantic hue (success, info, warning, warning_ink, danger, danger_ink, accent_ink)');
                    break;
                }
                at = flat.indexOf(prefix, at + 1);
            }
        }
    }
    if (flat.includes('window.focus(') && relative !== FOCUS_OWNER) {
        add('focus', 'moves focus itself', 'publish a FocusHandle and let SettingsPanelView::reconcile_focus own focus (R6)');
    }
    if ((flat.includes('Busy::ring(') || flat.includes('Busy::new(')) && relative !== BUSY_OWNER) {
        add('progress', 'builds a spinner by hand', 'settings_busy_message, settings_action_spinner or settings_query_spinner (R7)');
    }
}

function glyphRules(content, body, root, add) {
    if (!content.includes('use gpui')) return;
    const fonts = readFonts(root);
    if (!fonts) return;
    body.split('\n').forEach((line, index) => {
        if (isCommentLine(line) || NOT_DRAWN.some(call => line.includes(call))) return;
        for (const literal of stringLiterals(line)) {
            for (const character of decodeEscapes(literal)) {
                if (character.codePointAt(0) > 0x7f && !covered(fonts, character)) {
                    add('glyph', index + 1, `draws ${JSON.stringify(character)}, which the shipped fonts lack`, 'qol_gpui::icon::icon(Icon::…, size, ink)');
                }
            }
        }
    });
}

function depthRules(relative, body, add) {
    for (const [needle, what, use] of DEPTH_NEEDLES) {
        const at = body.indexOf(needle);
        if (at >= 0) add('depth', lineOf(body, at), `has ${what} (${needle})`, use);
    }
    if (relative !== KIT && body.includes('BoxShadow {')) {
        add('depth', lineOf(body, body.indexOf('BoxShadow {')), 'builds its own shadow', 'kit.window() or the kit SHADOW_FLOAT / SHADOW_RAISED recipes');
    }
    for (const match of body.matchAll(/\.border(_t|_b|_l|_r|_x|_y)?\(px\(\d/g)) {
        add('depth', lineOf(body, match.index), `sets a line width by hand (${match[0]}..)`, 'px(qol_theme::LINE)');
    }
    for (const match of body.matchAll(/\.opacity\(([^)]*)\)/g)) {
        if (literalOpacity(match[1])) {
            add('depth', lineOf(body, match.index), `dims by hand (.opacity(${match[1]}))`, 'qol_theme::OPACITY_DISABLED or OPACITY_REST');
        }
    }
}

function partRules(relative, content, body, add) {
    if (relative !== KIT && !relative.includes('gamepad/diagram/')) {
        for (const fn of fnBodies(body, name => /_(chip|badge|pill)$/.test(name))) {
            const signature = fn.rest.split('{')[0];
            if ((signature.includes('-> Div') || signature.includes('impl IntoElement')) && !fn.body.includes('.chip(')) {
                add('chip', lineOf(body, fn.index), `${fn.name} draws a chip by hand`, 'kit.chip(Chip::Key | KeyText | Count | Status | Tag, ground)');
            }
        }
    }
    if (!HEADING_OWNERS.includes(relative)) {
        for (const style of ['Heading', 'Masthead', 'Colophon']) {
            const at = body.indexOf(`.text(TextStyle::${style})`);
            if (at >= 0) add('heading', lineOf(body, at), `sets TextStyle::${style} itself`, 'kit.heading, kit.heading_title or SettingsGroupHeader');
        }
    }
    if (relative !== KIT) {
        for (const [needle, part] of [['fn empty_state', '.empty('], ['fn render_compact', '.notice('], ['fn render_status', '.notice('], ['fn tone_bar', '.notice(']]) {
            const at = body.indexOf(needle);
            if (at < 0) continue;
            const rest = body.slice(at);
            const end = rest.indexOf('\n}\n');
            if (!rest.slice(0, end < 0 ? rest.length : end).includes(part)) {
                add('heading', lineOf(body, at), `draws ${needle} by hand`, `kit${part}…)`);
            }
        }
    }
    for (const needle of ['fn surface_shadow', 'fn panel_shadow']) {
        const at = content.indexOf(needle);
        if (at >= 0) add('window-frame', lineOf(content, at), `keeps its own window shadow (${needle})`, 'kit.window(): square, the float shadow and the edge hairline');
    }
    const scrolls = (body.match(/\.overflow_y_scroll\(\)/g) || []).length + (body.match(/\.visible_range\(/g) || []).length;
    const cues = (body.match(/scroll_cue\(/g) || []).length;
    if (scrolls > cues) {
        add('scroll-cue', 0, `scrolls ${scrolls} lists but draws ${cues} scroll cues`, 'kit.scroll_cue(id, ScrollSource, ground) at the end of every scrolling list');
    }
    const scrollers = (body.match(/\.overflow_y_scroll\(\)|\.overflow_scroll\(\)/g) || []).length;
    const tracked = (body.match(/\.track_scroll\(/g) || []).length;
    if (scrollers > tracked) {
        add('scroller', 0, `scrolls ${scrollers} containers but tracks ${tracked} scroll handles`, '.track_scroll(SelectionScroll::handle()) on every .overflow_y_scroll(), kept on the chosen row with SelectionScroll::follow');
    }
    unscrolledColumns(body, add);
}

function unscrolledColumns(body, add) {
    const lines = body.split('\n').map(line => line.trim());
    lines.forEach((line, at) => {
        if (!LIST_CHILDREN.test(line)) return;
        let start = at;
        for (let i = at; i >= Math.max(0, at - 40); i--) {
            if (lines[i].includes('div()')) {
                start = i;
                break;
            }
        }
        const chain = lines.slice(start, at + 1).join('');
        if (!chain.includes('.flex_col()') || !/\.(h_full|size_full)\(\)/.test(chain)) return;
        if (SCROLLED_CHAIN.test(chain)) return;
        add('scroller', at + 1, 'lays a list of rows into a full-height column that cannot scroll', 'a scroller: .track_scroll(SelectionScroll::handle()).overflow_y_scroll() with kit.scroll_cue beside it, so rows past the window scroll instead of squeezing or running under the hint bar');
    });
}

function siblingsDraw(root, relative, part) {
    if (!root) return false;
    const dir = path.join(root, path.dirname(relative));
    let names = [];
    try {
        names = fs.readdirSync(dir);
    } catch {
        return false;
    }
    return names
        .filter(name => name.endsWith('.rs') && name !== path.basename(relative))
        .filter(name => !isTestFile(`${path.dirname(relative)}/${name}`))
        .some(name => {
            try {
                return beforeTests(fs.readFileSync(path.join(dir, name), 'utf8')).includes(part);
            } catch {
                return false;
            }
        });
}

function openingRules(relative, body, root, add) {
    if (!inSettingsScope(relative) || relative.startsWith(COMPONENTS)) return;
    const lines = body.split('\n');
    lines.forEach((line, index) => {
        if (!isCommentLine(line) && line.includes('pictures::chevron(')) {
            add('opening', index + 1, 'draws the open part by hand', OPENING_USE);
        }
    });
    const first = lines.findIndex(line => !isCommentLine(line) && OPENING_VERB.test(line));
    if (first < 0 || body.includes(OPENING_PART)) return;
    if (!body.includes('SettingsRow::') && siblingsDraw(root, relative, OPENING_PART)) return;
    add('opening', first + 1, 'names enter "open" or an Open action but no row it opens ends in the open part', OPENING_USE);
}

function launchingRules(relative, body, root, add) {
    if (!inSettingsScope(relative) || relative.startsWith(COMPONENTS)) return;
    const lines = body.split('\n');
    const first = lines.findIndex(line => !isCommentLine(line) && LAUNCHING_ACTION.test(line));
    if (first < 0 || body.includes(LAUNCHING_PART)) return;
    if (!body.includes('SettingsRow::') && siblingsDraw(root, relative, LAUNCHING_PART)) return;
    add('launching', first + 1, 'names a Launch or Visit action but no row it launches ends in the launch part', LAUNCHING_USE);
}

function endingRules(relative, body, add) {
    if (!inSettingsScope(relative)) return;
    body.split('\n').forEach((line, index) => {
        if (isCommentLine(line)) return;
        const mark = ROW_MARKS.find(needle => line.includes(needle));
        if (mark) add('ending', index + 1, `ends a settings row in a mark other than the chevron (${mark.replace('(', '')})`, ENDING_USE);
    });
}

function factRules(relative, body, add) {
    if (!inSettingsScope(relative) || FACT_OWNERS.some(owner => relative.startsWith(owner))) return;
    body.split('\n').forEach((line, index) => {
        if (isCommentLine(line) || !line.includes('settings_value_text(')) return;
        add('row-fact', index + 1, 'states a settings row\'s fact as loose text', FACT_USE);
    });
}

function innermostFunctions(code) {
    const found = [];
    for (const match of code.matchAll(/\bfn\s+([A-Za-z_][A-Za-z0-9_]*)/g)) {
        let j = match.index + match[0].length;
        let depth = 0;
        while (j < code.length) {
            const c = code[j];
            if (c === '(' || c === '[' || c === '<') depth++;
            else if (c === ')' || c === ']' || c === '>') depth--;
            else if (depth <= 0 && (c === '{' || c === ';')) break;
            j++;
        }
        if (code[j] !== '{') continue;
        const start = j;
        let braces = 0;
        do {
            if (code[j] === '{') braces++;
            else if (code[j] === '}') braces--;
            j++;
        } while (j < code.length && braces > 0);
        const text = code.slice(start, j);
        if (!/\bfn\s+[A-Za-z_]/.test(text)) found.push({ name: match[1], start, text });
    }
    return found;
}

function sliderRules(relative, content, add) {
    if (relative.startsWith(SLIDER_OWNER)) return;
    const code = serde.production(relative, content)?.skeleton;
    if (!code) return;
    for (const fn of innermostFunctions(code)) {
        if (SLIDER_SECOND_AXIS.test(fn.text)) continue;
        const byHand = SLIDER_LEFT_EDGE.test(fn.text) && SLIDER_DIVIDES.test(fn.text) && /width/i.test(fn.text);
        const throughCanvas = /\bto_normalized\s*\(/.test(fn.text) && /\.x\b/.test(fn.text) && !/\.y\b/.test(fn.text);
        if (byHand || throughCanvas) {
            add('slider', lineOf(code, fn.start), `fn ${fn.name} turns a pointer into a fraction of a track, a slider of its own`, SLIDER_USE);
        }
    }
    const drag = [...code.matchAll(SLIDER_DRAG)];
    if (drag.length > 0 && !/\bSliderField\b/.test(code)) {
        add('slider', lineOf(code, drag[0].index), `drives the slider drag (${drag[0][1]}) under a look other than the shared slider's SliderField`, SLIDER_USE);
    }
}

function settingsPageRules(relative, body, add) {
    if (!relative.startsWith(SETTINGS_PAGES) || !/impl CustomSettingsBreadcrumbs for/.test(body)) return;
    const page = (what, use) => add('settings-page', 0, what, use);
    if (!body.includes('settings_list()')) {
        page('lays its rows out without settings_list()', 'settings_page().child(SelectionScroll::scroller(id, settings_list(), settings_rows(), rows, ground)), with SelectionScroll::reveal(index) when a key moves the selection');
    }
    if (!body.includes('SettingsGroupHeader::new(')) {
        page('has no group headers', 'SettingsGroupHeader::new(title, Some(colophon), kit).current(..) over each group of rows (R8: the masthead and its colophon)');
    }
    if (!body.includes('settings_value_group()')) {
        page('puts no value or action at the right of its rows', 'settings_value_group() holding settings_value_text(value, tone, ground, kit), with a row that acts right here ending in settings_action_word(id, verb, busy, row, kit), never a button (see "Row endings" in qol-gpui-theme)');
    }
    if (ACTION_WORD.test(body) && !body.includes('settings_action_word(')) {
        page('runs row actions but names none at the row end', ACTION_WORD_USE);
    }
    if (!/fn settings_hints\s*\(/.test(body)) {
        page('names no keys in the hint bar', 'CustomSettingsBreadcrumbs::settings_hints returning CustomHints with SettingsHint::new(Key::ENTER, action) and SettingsHint::new(Key::UP_DOWN, "move")');
    }
    if (!/\bintent\(|\bListStep::/.test(body)) {
        page('matches raw key names', 'qol_gpui::list_keys::ListStep for the keys that move, intent(key, ..) and escape_step(..) for the rest, so every core tool moves and activates the same way');
    }
    if (namesCrumbs(body) && !body.includes('deck::render(')) {
        page('opens a deeper level in place of its own rows', 'deck::render(kit, card, DeckFrame { depth, slide: deck::slide(..), closing, marks, .. }) for every level settings_breadcrumbs names, as Shortcuts and Hotkeys open their editors');
    }
}

function closingBrace(text, open) {
    let depth = 0;
    for (let at = open; at < text.length; at += 1) {
        if (text[at] === '{') depth += 1;
        if (text[at] === '}') depth -= 1;
        if (depth === 0) return at;
    }
    return text.length;
}

function footerQuestionRules(body, add) {
    const code = body.split('\n').map(line => (isCommentLine(line) ? '' : line)).join('\n');
    for (const match of code.matchAll(/\bCustomHints\s*\{/g)) {
        const open = match.index + match[0].length - 1;
        if (/(^|[\s,{])question\s*:/.test(code.slice(open + 1, closingBrace(code, open)))) {
            add('footer-question', lineOf(code, match.index), 'asks a question in the hint bar through CustomHints', FOOTER_QUESTION_USE);
        }
    }
    const lines = code.split('\n').map(compact);
    lines.forEach((flat, index) => {
        if (!flat.includes('.question(')) return;
        const chain = lines.slice(Math.max(0, index - 8), index + 1).join('');
        if (chain.includes('SettingsHintBar::new(') && !chain.slice(chain.lastIndexOf('SettingsHintBar::new(')).includes(';')) {
            add('footer-question', index + 1, 'asks a question in the hint bar through SettingsHintBar::question', FOOTER_QUESTION_USE);
        }
    });
}

function namesCrumbs(body) {
    const start = body.search(/fn settings_breadcrumbs\s*\(/);
    if (start < 0) return false;
    const open = body.indexOf('{', start);
    if (open < 0) return false;
    let depth = 0;
    for (let at = open; at < body.length; at += 1) {
        if (body[at] === '{') depth += 1;
        if (body[at] === '}') depth -= 1;
        if (depth === 0) {
            const returned = body.slice(open + 1, at).replace(/\s+/g, '');
            return returned !== 'Vec::new()' && returned !== 'vec![]';
        }
    }
    return false;
}

function rustViolations(relative, content, root) {
    const found = [];
    const add = (rule, line, what, use) => found.push({ rule, line, what, use });
    const lines = content.split('\n');
    const compacts = lines.map(compact);
    const body = beforeTests(content);
    const ladders = readTheme(root);
    lines.forEach((line, index) => {
        const at = (rule, what, use) => add(rule, index + 1, what, use);
        const flat = compacts[index];
        lineRules(relative, line, flat, compacts[index + 1] || '', at);
        if (ladders) ladderRules(flat, ladders, at);
        if (inSettingsScope(relative)) settingsScopeRules(relative, flat, at);
        const window = compacts.slice(index, index + 8).join('');
        if (flat.includes('.absolute()')
            && (window.includes('.left_0()') || window.includes('.right_0()'))
            && window.includes('.top_0()') && window.includes('.bottom_0()')
            && ['.w(px(1.', '.w(px(2.', '.w(px(3.', '.w(px(4.'].some(width => window.includes(width))
            && window.includes('.bg(')) {
            at('side-line', 'draws a thin strip on an edge', 'a ground and a status dot (law 6)');
        }
        if (flat.includes('.size_full()') && builderAround(compacts, index).includes('.rounded(')) {
            at('square-window', 'rounds a window', 'kit.window(); a window is square, only what sits inside it is rounded');
        }
    });
    glyphRules(content, body, root, add);
    depthRules(relative, body, add);
    partRules(relative, content, body, add);
    openingRules(relative, body, root, add);
    launchingRules(relative, body, root, add);
    endingRules(relative, body, add);
    factRules(relative, body, add);
    settingsPageRules(relative, body, add);
    sliderRules(relative, content, add);
    for (const drift of look.oneLookViolations(relative, content, ladders)) add(drift.rule, drift.line, drift.what, drift.use);
    for (const word of hints.hintWordViolations(relative, content, hints.readWords(root))) add(word.rule, word.line, word.what, word.use);
    for (const hint of live.liveHintViolations(relative, content, root)) add(hint.rule, hint.line, hint.what, hint.use);
    for (const click of lifts.clickLiftViolations(relative, content, root)) add(click.rule, click.line, click.what, click.use);
    for (const click of hands.clickHandViolations(relative, content, root)) add(click.rule, click.line, click.what, click.use);
    for (const style of hover.hoverViolations(relative, content)) add(style.rule, style.line, style.what, style.use);
    for (const field of types.typePointerViolations(relative, content)) add(field.rule, field.line, field.what, field.use);
    for (const field of carets.typeCaretViolations(relative, content, root)) add(field.rule, field.line, field.what, field.use);
    for (const field of selects.typeSelectViolations(relative, content, root)) add(field.rule, field.line, field.what, field.use);
    for (const field of keys.typeKeysViolations(relative, content)) add(field.rule, field.line, field.what, field.use);
    for (const key of lists.listKeysViolations(relative, content)) add(key.rule, key.line, key.what, key.use);
    for (const key of escapes.escapeBackViolations(relative, content, root)) add(key.rule, key.line, key.what, key.use);
    for (const text of units.plainUnitsViolations(relative, content)) add(text.rule, text.line, text.what, text.use);
    for (const list of nothing.noMatchViolations(relative, content, root)) add(list.rule, list.line, list.what, list.use);
    for (const failure of failures.couldNotViolations(relative, content)) add(failure.rule, failure.line, failure.what, failure.use);
    for (const press of presses.pressFailViolations(relative, content)) add(press.rule, press.line, press.what, press.use);
    for (const list of empties.emptyListViolations(relative, content)) add(list.rule, list.line, list.what, list.use);
    for (const tile of letters.tileLetterViolations(relative, content)) add(tile.rule, tile.line, tile.what, tile.use);
    for (const text of switches.switchFirstViolations(relative, content)) add(text.rule, text.line, text.what, text.use);
    for (const step of wheel.wheelStepViolations(relative, content, root)) add(step.rule, step.line, step.what, step.use);
    return found;
}

function hasRawColour(source) {
    const line = source.replace(/url\([^)]*\)/g, '');
    for (const match of line.matchAll(/#([0-9a-fA-F]+)/g)) {
        const length = match[1].length;
        const before = line[match.index - 1] || '';
        const after = line[match.index + match[0].length] || '';
        if ([3, 4, 6, 8].includes(length) && !/[0-9a-fA-F]/.test(after) && !/[A-Za-z0-9_&]/.test(before)) return true;
    }
    for (const match of line.matchAll(/rgba?\(\s*/g)) {
        const after = line.slice(match.index + match[0].length);
        if (/^\d/.test(after)) return true;
        if (!after.startsWith('var(') && /^[A-Za-z_]/.test(after)) return true;
    }
    return /(^|[^A-Za-z0-9_-])(black|white)([^A-Za-z0-9_-]|$)/.test(line);
}

function literalTime(value) {
    return /(^|[^A-Za-z0-9-])\d*\.?\d+m?s(?![A-Za-z0-9])/.test(value);
}

function isBlockCommentLine(trimmed) {
    return trimmed.startsWith('/*') || trimmed.startsWith('*');
}

function cssViolations(relative, content) {
    const found = [];
    const tokenOwner = WEB_TOKEN_OWNERS.includes(relative);
    content.split('\n').forEach((line, index) => {
        const add = (rule, what, use) => found.push({ rule, line: index + 1, what, use });
        const trimmed = line.trim();
        if (isBlockCommentLine(trimmed)) return;
        if (hasRawColour(line)) {
            add('colour', `writes a colour literal: ${trimmed}`, 'a semantic token var(--bg-*|--text-*|--border-*|--accent…) or rgba(var(--accent-rgb), a)');
        }
        const declaration = /^\s*([a-z-]+)\s*:\s*(.+?);?\s*$/.exec(line);
        if (!declaration || tokenOwner) return;
        const [, property, value] = declaration;
        if (property === 'font-size' && !(value.startsWith('var(--qol-') || value.startsWith('var(--fs-') || value === '0' || value === 'inherit')) {
            add('text-style', `font-size: ${value}`, 'var(--qol-text-*-size) or var(--fs-*)');
        }
        if (property === 'font-family' && !(value.startsWith('var(--font-') || value === 'inherit')) {
            add('font', `font-family: ${value}`, 'var(--font-sans), var(--font-mono), var(--font-ui) or var(--font-data)');
        }
        if (['transition', 'animation', 'transition-duration', 'animation-duration'].includes(property) && literalTime(value)) {
            add('motion', `${property}: ${value}`, 'var(--qol-motion-quick|settle|travel|fade|loop) or var(--dur-*)');
        }
        if (property === 'box-shadow' && !(value === 'none' || value.split(', ').every(layer => layer.startsWith('var(--qol-')))) {
            add('depth', `box-shadow: ${value}`, 'var(--qol-shadow-float) or var(--qol-shadow-raised)');
        }
        const huedLeft = property === 'border-left'
            && ['accent', 'success', 'danger', 'warning'].some(hue => value.includes(`var(--${hue}`) || value.includes(`--${hue}-rgb`))
            && !value.startsWith('14px');
        if (property === 'border-left-color' || huedLeft) {
            add('side-line', `${property}: ${value}`, 'the selection language [data-selected="true"] and a ground; never a coloured side line');
        }
    });
    return found;
}

function jsViolations(relative, content) {
    const found = [];
    const view = relative.startsWith(WEB_VIEWS) && !relative.startsWith(WEB_DEV);
    content.split('\n').forEach((line, index) => {
        const add = (rule, what, use) => found.push({ rule, line: index + 1, what, use });
        const trimmed = line.trim();
        if (isCommentLine(line) || trimmed.startsWith('*')) return;
        if (hasRawColour(line)) add('colour', `writes a colour literal: ${trimmed}`, 'a CSS class using semantic tokens, or read the token with getComputedStyle');
        if (!view) return;
        for (const match of line.matchAll(/style="([^"]*)"/g)) {
            if (!match[1].includes('${')) add('inline-style', `style="${match[1]}"`, "a class in the view's stylesheet built from tokens");
        }
        for (const match of line.matchAll(/<(p|h1|h[3-6])>/g)) {
            add('bare-text', `a bare <${match[1]}>`, 'PageShell subtitle, a <section> with a .section-header <h2>, or a classed row part (ListRowTitle, ListRowText, .empty)');
        }
        for (const match of line.matchAll(/<(h[3-6])\b/g)) {
            add('bare-text', `an <${match[1]}> heading`, 'a <section> whose .section-header holds an <h2>');
        }
    });
    return found;
}

function isTestFile(relative) {
    return /(^|[/])(tests|examples)[/]/.test(relative)
        || /_tests?\.rs$/.test(relative)
        || /\.test\.(c?m?js)$/.test(relative);
}

function isGenerated(relative) {
    return /(^|[/])generated-[^/]*$/.test(relative) || /[/]vendor[/]/.test(relative);
}

function designViolations(relative, content, root) {
    if (!content || isTestFile(relative) || isGenerated(relative)) return [];
    if (relative.endsWith('.rs') && root && serde.isTestFile(path.join(root, relative))) return [];
    const extension = path.extname(relative);
    if (extension === '.rs') {
        const found = SURFACE_ROOT.test(relative) ? rustViolations(relative, content, root) : [];
        footerQuestionRules(beforeTests(content), (rule, line, what, use) => found.push({ rule, line, what, use }));
        return found;
    }
    if (WEB_ROOT.test(relative) && extension === '.css') return cssViolations(relative, content);
    if (WEB_ROOT.test(relative) && ['.js', '.mjs'].includes(extension)) return jsViolations(relative, content);
    return [];
}

function violationKey(violation) {
    return `${violation.rule}\u0000${violation.what}`;
}

function newViolations(relative, before, after, root) {
    const counts = new Map();
    for (const violation of designViolations(relative, before || '', root)) {
        if (TREE_RULES.has(violation.rule)) continue;
        const key = violationKey(violation);
        counts.set(key, (counts.get(key) || 0) + 1);
    }
    const fresh = [];
    for (const violation of designViolations(relative, after, root)) {
        const key = violationKey(violation);
        const left = counts.get(key) || 0;
        if (left > 0) {
            counts.set(key, left - 1);
            continue;
        }
        fresh.push(violation);
    }
    return fresh;
}

function workspaceRoot(filePath) {
    let dir = path.dirname(filePath);
    for (let i = 0; i < 32; i++) {
        if (fs.existsSync(path.join(dir, 'libs', 'theme')) || fs.existsSync(path.join(dir, '.git'))) return dir;
        const parent = path.dirname(dir);
        if (parent === dir) return null;
        dir = parent;
    }
    return null;
}

function relativeTo(root, filePath) {
    return path.relative(root, filePath).split(path.sep).join('/');
}

function formatViolations(relative, violations) {
    const shown = violations.slice(0, 12).map(violation => {
        const at = violation.line ? `${relative}:${violation.line}` : relative;
        return `  - ${at} ${violation.what}\n    use: ${violation.use}`;
    });
    if (violations.length > 12) shown.push(`  … and ${violations.length - 12} more`);
    return shown.join('\n');
}

function walk(dir, found = []) {
    let entries = [];
    try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
        return found;
    }
    for (const entry of entries) {
        if (entry.name === 'node_modules' || entry.name === 'target' || entry.name.startsWith('.')) continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full, found);
        else found.push(full);
    }
    return found;
}

function scan(root, targets) {
    const files = targets.flatMap(target => {
        const full = path.resolve(root, target);
        try {
            return fs.statSync(full).isDirectory() ? walk(full) : [full];
        } catch {
            return [];
        }
    });
    return files
        .filter(file => SCANNED_EXTENSIONS.has(path.extname(file)))
        .sort()
        .map(file => {
            const relative = relativeTo(root, file);
            return { relative, violations: designViolations(relative, fs.readFileSync(file, 'utf8'), root) };
        });
}

function cli(argv) {
    const [rootArg, ...targets] = argv;
    if (!rootArg) {
        process.stderr.write('usage: qol-design-guard.cjs <workspace-root> [path ...]\n');
        return 2;
    }
    const root = path.resolve(rootArg);
    const report = scan(root, targets.length ? targets : ['libs/gpui/src', 'apps/tray/src', 'apps/tray/ui', 'plugins']);
    let flagged = 0;
    for (const { relative, violations } of report) {
        if (violations.length === 0) continue;
        flagged++;
        process.stdout.write(`FLAG ${relative} (${violations.length})\n${formatViolations(relative, violations)}\n`);
    }
    process.stdout.write(`${report.length} files scanned, ${report.length - flagged} pass, ${flagged} flagged\n`);
    return flagged ? 1 : 0;
}

module.exports = { designViolations, newViolations, workspaceRoot, relativeTo, formatViolations, scan };

if (require.main === module) process.exit(cli(process.argv.slice(2)));
