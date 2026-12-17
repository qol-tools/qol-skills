'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { wheelStepViolations, CONTROLS, OWNER } = require('../bin/wheel-steps.cjs');
const { designViolations, newViolations } = require('../bin/qol-design-guard.cjs');

const PAGE = 'apps/tray/src/settings_surface/platform/native_tools/fixture/view.rs';

const listener = body => `impl View {
    fn render_list(&self, cx: &mut Context<Self>) -> Div {
        settings_list().on_scroll_wheel(cx.listener(|view: &mut Self, event: &ScrollWheelEvent, _, cx| {
${body}
            cx.notify();
        }))
    }
}
`;

const HAND_ROLLED = {
    'the wheel_steps loop': listener('            for step in wheel_steps(&event.delta, ROW) { view.move_selection(step); }'),
    'wheel_rows and wheel_by': listener('            let rows = wheel_rows(&event.delta, ROW);\n            view.list.wheel_by(rows, view.count());'),
    'the owner accumulator through ScrollList::scroll_by': listener('            let lines = -f32::from(event.delta.pixel_delta(px(ROW)).y) / ROW;\n            view.list.scroll_by(lines, view.count());'),
    'inline pixel math rounded to rows': listener('            let dy = f32::from(event.delta.pixel_delta(px(ROW)).y);\n            let rows = (dy / ROW).round() as isize;\n            view.selected = view.selected.saturating_add_signed(rows);'),
    'a match on the delta cast to rows': listener('            let lines = match event.delta { ScrollDelta::Lines(l) => l.y, ScrollDelta::Pixels(p) => f32::from(p.y) / ROW };\n            view.offset = view.offset.saturating_add_signed(lines as isize);'),
    'a sign test on the delta': listener('            if event.delta.pixel_delta(px(1.)).y < px(0.) { view.move_down() } else { view.move_up() }'),
    'a direct closure on the wheel': `fn render(&self) -> Div {
    div().on_scroll_wheel(move |event, _, cx| {
        let rows = f32::from(event.delta.pixel_delta(px(40.)).y).trunc();
        STEP.with(|step| step.set(rows));
    })
}
`,
    'a renamed helper in the same file': `impl View {
    fn render_list(&self, cx: &mut Context<Self>) -> Div {
        settings_list().on_scroll_wheel(cx.listener(|view: &mut Self, event: &ScrollWheelEvent, _, cx| {
            view.travel(f32::from(event.delta.pixel_delta(px(1.)).y));
            cx.notify();
        }))
    }

    fn travel(&mut self, dy: f32) {
        let notches = dy / ROW;
        self.selected = (self.selected as f32 + notches.floor()) as usize;
    }
}
`,
    'a method reference listener': `impl View {
    fn render_list(&self, cx: &mut Context<Self>) -> Div {
        settings_list().on_scroll_wheel(cx.listener(Self::on_wheel))
    }

    fn on_wheel(&mut self, event: &ScrollWheelEvent, _: &mut Window, cx: &mut Context<Self>) {
        let rows = qol_gpui::scroll_list::wheel_rows(&event.delta, ROW);
        self.list.wheel_by(rows, self.count());
        cx.notify();
    }
}
`,
    'a free function taking the delta': `fn rows_of(delta: &ScrollDelta) -> isize {
    delta.pixel_delta(px(ROW)).y.signum() as isize
}
`,
    'a closure handed back from another function': `pub fn wheel_handler(view: WeakEntity<View>) -> impl Fn(&ScrollWheelEvent, &mut Window, &mut App) {
    move |event, _, cx| {
        let rows = (f32::from(event.delta.pixel_delta(px(1.)).y) / 40.0).ceil();
        let _ = view.update(cx, |view, _| view.offset += rows);
    }
}
`,
};

test('flags every hand-rolled way of turning the wheel into list or selection steps', () => {
    for (const [name, source] of Object.entries(HAND_ROLLED)) {
        const found = wheelStepViolations(PAGE, source, null);
        assert.ok(found.length >= 1, `${name}: ${JSON.stringify(found)}`);
        for (const finding of found) {
            assert.strictEqual(finding.rule, 'wheel-steps', name);
            assert.match(finding.what, /turns it into whole list or selection steps|turns the scroll wheel into whole list or selection steps/, name);
            assert.match(finding.use, /SelectionScroll::scroller/, name);
        }
    }
});

test('the design guard reports the rule for every surface root', () => {
    const source = HAND_ROLLED['wheel_rows and wheel_by'];
    for (const relative of [PAGE, 'libs/gpui/src/crumb_trail/mod.rs', 'plugins/removeapp/src/ui/mod.rs']) {
        const found = designViolations(relative, source, null).filter(violation => violation.rule === 'wheel-steps');
        assert.strictEqual(found.length, 1, relative);
    }
});

function workspace(files) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wheel-steps-'));
    for (const [relative, content] of Object.entries(files)) {
        const file = path.join(root, relative);
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, content);
    }
    return root;
}

test('follows the wheel into a helper in another file of the same crate', () => {
    const view = 'plugins/fixture/src/ui/view.rs';
    const helpers = {
        'a renamed module function': ['plugins/fixture/src/ui/paging.rs', 'pub fn page_by(state: &mut State, dy: f32) {\n    state.first = (state.first as f32 + dy / 44.0).round() as usize;\n}\n', 'paging::page_by(&mut this.state, f32::from(event.delta.pixel_delta(px(1.)).y))'],
        'a method on a field': ['plugins/fixture/src/ui/pager.rs', 'impl Pager {\n    pub fn glide(&mut self, travel: f32) {\n        let whole = travel.trunc();\n        self.first = self.first.saturating_add_signed(whole as isize);\n    }\n}\n', 'this.state.pager.glide(f32::from(event.delta.pixel_delta(px(1.)).y))'],
        'the delta handed over whole': ['plugins/fixture/src/ui/delta.rs', 'pub fn notches(delta: ScrollDelta) -> i32 {\n    let y = f32::from(delta.pixel_delta(px(40.)).y);\n    if y > 0.0 { 1 } else { -1 }\n}\n', 'this.step(crate::ui::delta::notches(event.delta))'],
    };
    for (const [name, [helper, content, call]] of Object.entries(helpers)) {
        const source = `impl View {\n    fn render(&self, cx: &mut Context<Self>) -> Div {\n        div().on_scroll_wheel(cx.listener(|this: &mut Self, event: &ScrollWheelEvent, _, cx| {\n            ${call};\n            cx.notify();\n        }))\n    }\n}\n`;
        const root = workspace({ [view]: source, [helper]: content });
        try {
            const found = wheelStepViolations(view, source, root);
            assert.strictEqual(found.length, 1, `${name}: ${JSON.stringify(found)}`);
            assert.match(found[0].what, new RegExp(`hands the scroll wheel to ${helper.replace(/[.]/g, '\\.')}`), name);
            assert.deepStrictEqual(wheelStepViolations(view, source, null), [], `${name} needs the workspace to see the helper`);
        } finally {
            fs.rmSync(root, { recursive: true, force: true });
        }
    }
});

test('passes the native scroller, pixel scrolling and wheel handlers that only stop the event', () => {
    const sources = {
        'the native scroller': 'impl View {\n    fn render_list(&self, rows: Vec<AnyElement>) -> Div {\n        self.scroll.scroller("list", settings_list(), settings_rows(), rows, kit().grounds.pane)\n    }\n\n    fn move_selection(&mut self, direction: isize) {\n        if direction < 0 { self.selected = self.selected.saturating_sub(1) } else { self.selected += 1 }\n        self.scroll.reveal(self.selected);\n    }\n}\n',
        'a pixel scroller': 'impl Slab {\n    fn on_wheel(&mut self, event: &ScrollWheelEvent, cx: &mut Context<Self>) {\n        let dy = event.delta.pixel_delta(px(20.)).y;\n        self.offset = (self.offset + dy).clamp(px(0.), self.max_offset);\n        cx.notify();\n    }\n}\n',
        'a handler that only stops the event': 'fn render() -> Div {\n    div().on_scroll_wheel(|_, _, cx| cx.stop_propagation())\n}\n',
        'test code': 'fn render() -> Div { div() }\n#[cfg(test)]\nmod tests {\n    fn rows(delta: &ScrollDelta) -> isize { wheel_rows(delta, 40.0) }\n}\n',
        'a file without a wheel': 'fn rows(count: usize) -> isize { (count as f32 / 2.0).round() as isize }\n',
    };
    for (const [name, source] of Object.entries(sources)) {
        assert.deepStrictEqual(wheelStepViolations(PAGE, source, null), [], name);
    }
});

test('the owner file and the listed wheel controls pass', () => {
    const owner = 'pub fn wheel_rows(delta: &gpui::ScrollDelta, row_height: f32) -> isize {\n    wheel_travel(delta, row_height).round() as isize\n}\n';
    assert.deepStrictEqual(wheelStepViolations(OWNER, owner, null), []);
    for (const control of CONTROLS) {
        assert.ok(control.why.length > 20, control.path);
        const source = `impl View {\n    fn ${control.fn}(&mut self, event: &ScrollWheelEvent, cx: &mut Context<Self>) {\n        let steps = accumulate_steps(&mut self.wheeled, wheel_travel(&event.delta, 40.0));\n        self.zoom_by(steps);\n    }\n}\n`;
        assert.deepStrictEqual(wheelStepViolations(control.path, source, null), [], control.path);
        assert.strictEqual(wheelStepViolations(control.path, source.replace(`fn ${control.fn}(`, 'fn renamed('), null).length, 1, `${control.path} only lists ${control.fn}`);
    }
});

test('a listed control stops the search into its callees, an unlisted caller does not', () => {
    const relative = 'plugins/launcher/src/ui/render.rs';
    const source = `impl LauncherView {\n    fn render(&mut self, cx: &mut Context<Self>) -> Div {\n        div().on_scroll_wheel(cx.listener(move |this: &mut Self, event: &ScrollWheelEvent, _, cx| {\n            this.step_trail(event, 3, cx);\n        }))\n    }\n\n    fn step_trail(&mut self, event: &ScrollWheelEvent, count: usize, cx: &mut Context<Self>) {\n        let step = accumulate_steps(&mut self.state.trail_wheel, wheel_travel(&event.delta, 40.0));\n        if step > 0 { self.state.scroll_list.move_down(count) }\n    }\n}\n`;
    assert.deepStrictEqual(wheelStepViolations(relative, source, null), []);
    const renamed = source.replaceAll('step_trail', 'step_other');
    assert.strictEqual(wheelStepViolations(relative, renamed, null).length, 1);
});

test('an edit is judged on the wheel steps it adds', () => {
    const existing = HAND_ROLLED['wheel_rows and wheel_by'];
    const count = (before, after) => newViolations(PAGE, before, after, null).filter(violation => violation.rule === 'wheel-steps').length;
    assert.strictEqual(count(existing, `${existing}\nfn other() {}\n`), 0);
    assert.strictEqual(count(existing, `${existing}\n${HAND_ROLLED['a free function taking the delta']}`), 1);
    assert.strictEqual(count('', existing), 1);
});
