use crate::settings_panel::components::SettingsRow;

fn click_in_the_chain(kit: Kit, cx: &mut Context<Self>) -> AnyElement {
    SettingsRow::rule(("pass-chain", 0usize), kit)
        .selected(true, true)
        .child(label())
        .on_click(cx.listener(|view, _, _, cx| view.click(cx)))
        .into_any_element()
}

fn readout_in_the_chain(kit: Kit) -> AnyElement {
    SettingsRow::rule(("pass-readout", 0usize), kit)
        .child(label())
        .readout()
        .into_any_element()
}

fn readout_after_a_question_mark(kit: Kit) -> Option<AnyElement> {
    Some(SettingsRow::setting(("pass-turbofish", 0usize), kit)
        .children::<Vec<AnyElement>>(content())
        .on_click(handler())
        .into_any_element())
}

fn click_in_a_later_statement(kit: Kit, cx: &mut Context<Self>) -> AnyElement {
    let mut line = SettingsRow::rule(("pass-later", 0usize), kit).child(label());
    if pending {
        line = line.child(spinner());
    }
    line.on_click(cx.listener(|view, _, _, cx| view.click(cx)))
        .into_any_element()
}

fn click_in_a_reassignment(kit: Kit, cx: &mut Context<Self>) -> AnyElement {
    let mut line = SettingsRow::setting(("pass-reassign", 0usize), kit);
    line = line.child(label());
    line = line.on_click(cx.listener(|view, _, _, cx| view.click(cx)));
    line.into_any_element()
}

fn click_after_a_shadowing_let(kit: Kit) -> AnyElement {
    let line = SettingsRow::setting(("pass-shadow", 0usize), kit);
    let line = line.child(label()).on_click(handler());
    line.into_any_element()
}

fn click_after_a_match(kit: Kit, lifted: Option<usize>, cx: &mut Context<Self>) -> AnyElement {
    let mut row = match lifted {
        Some(carried) => self.carried_slot(carried),
        _ => SettingsRow::rule(("pass-match", 0usize), kit).child(label()),
    };
    if extra {
        row = row.child(extra_content());
    }
    row.on_click(cx.listener(|view, _, _, cx| view.click(cx)))
        .into_any_element()
}

fn hands_the_builder_to_its_caller(kit: Kit) -> SettingsRow {
    SettingsRow::rule(("pass-builder", 0usize), kit).child(label())
}

fn builder_with_a_binding(kit: Kit) -> SettingsRow {
    let row = SettingsRow::rule(("pass-builder-binding", 0usize), kit);
    row.child(label())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn bare_row_in_a_test(kit: Kit) -> AnyElement {
        SettingsRow::rule(("pass-test", 0usize), kit).into_any_element()
    }
}
