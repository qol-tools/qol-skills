use crate::settings_panel::components::SettingsRow;

fn chain_tail(kit: Kit) -> AnyElement {
    SettingsRow::rule(("fail-chain-tail", 0usize), kit)
        .selected(true, true)
        .child(label())
        .into_any_element()
}

fn only_in_an_if(kit: Kit, cx: &mut Context<Self>, front: bool) -> AnyElement {
    let mut element = SettingsRow::setting(("fail-if", 0usize), kit)
        .child(label());
    if front {
        element = element.on_click(cx.listener(|view, _, _, cx| view.click(cx)));
    }
    element.into_any_element()
}

fn only_in_a_match(kit: Kit, handler: Option<Handler>) -> impl IntoElement {
    let line = SettingsRow::lead(("fail-match", 0usize), kit).child(label());
    match handler {
        Some(handler) => line.on_click(handler),
        None => line,
    }
}

fn nested_argument(kit: Kit) -> Div {
    div().child(
        SettingsRow::rule(("fail-argument", 0usize), kit)
            .lifted(1.0)
            .children(content()),
    )
}

fn click_on_another_element(kit: Kit, cx: &mut Context<Self>) -> AnyElement {
    SettingsRow::add(("fail-other-element", 0usize), kit)
        .child(div().id("button").on_click(cx.listener(|view, _, _, cx| view.click(cx))))
        .into_any_element()
}

fn click_in_a_closure(kit: Kit, cx: &mut Context<Self>) -> AnyElement {
    let row = SettingsRow::rule(("fail-closure", 0usize), kit);
    let attach = |row: SettingsRow| {
        row.on_click(cx.listener(|view, _, _, cx| view.click(cx)))
    };
    attach(row).into_any_element()
}

fn string_and_comment_do_not_count(kit: Kit) -> AnyElement {
    SettingsRow::rule(("fail-text", 0usize), kit)
        .child(label_with(".on_click( and .readout()"))
        // .on_click(handler)
        .into_any_element()
}
