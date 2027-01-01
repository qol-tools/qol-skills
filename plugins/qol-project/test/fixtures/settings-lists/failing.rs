use qol_config::pages::{Group, Page, Row};
use qol_gpui::settings_panel::SettingsRow;

fn fails_bound_first(s: &S) -> Vec<Row> {
    let listed: Vec<Row> = s
        .items
        .iter()
        .map(|p| Row::new(p.name.clone(), "d", None))
        .collect();
    let mut rows = vec![
        Row::header("a", "d"),
        Row::new("x", "d", None),
        Row::header("b", "d"),
    ];
    rows.extend(listed);
    rows
}

fn fails_bound_state_row(s: &S) -> Page {
    let mut g = Group::new("a", "d");
    for p in &s.items {
        g.push(Row::new("x", p.name.clone()));
    }
    let took = Row::new("t", "Took");
    g.push(took.value(s.time));
    Page::new("t").group(g)
}

fn fails_chain(s: &S) -> Vec<Row> {
    std::iter::once(Row::header("a", "d"))
        .chain(std::iter::once(Row::new("x", "d", None)))
        .chain(s.items.iter().map(|p| Row::new(p.name.clone(), "d", None)))
        .collect()
}

fn fails_direct_view(&self) -> AnyElement {
    let mut body = div()
        .child(SettingsGroupHeader::new("a", None, k))
        .child(SettingsRow::setting("x", k))
        .child(SettingsGroupHeader::new("b", None, k));
    for p in &self.items {
        body = body.child(SettingsRow::setting(p.id, k));
    }
    body.into_any_element()
}

fn fails_fixed_after_list(s: &S) -> Vec<Row> {
    let mut rows = vec![Row::header("a", "d")];
    for p in &s.items {
        rows.push(Row::new(p.name.clone(), "d", None));
    }
    rows.push(Row::new("Took", "d", None).value("5 s"));
    rows
}

fn fails_fixed_each_side(s: &S) -> Vec<Row> {
    let mut rows = vec![Row::new("Link", "d", None)];
    rows.extend(s.items.iter().map(|p| Row::new(p.name.clone(), "d", None)));
    rows.push(Row::new("Decline", "d", None));
    rows
}

fn fails_for_each(s: &S) -> Vec<Row> {
    let mut rows = vec![
        Row::header("a", "d"),
        Row::new("x", "d", None),
        Row::header("b", "d"),
    ];
    s.items
        .iter()
        .for_each(|p| rows.push(Row::new(p.name.clone(), "d", None)));
    rows
}

fn fails_for_loop(s: &S) -> Vec<Row> {
    let mut rows = vec![Row::header("a", "d")];
    rows.push(Row::new("x", "d", None));
    rows.push(Row::header("b", "d"));
    for p in &s.items {
        rows.push(Row::new(p.name.clone(), "d", None));
    }
    rows
}

fn fails_helper_with_header(s: &S) -> Vec<Row> {
    let mut rows = vec![Row::header("a", "d"), Row::new("x", "d", None)];
    rows.extend(helper_with_header_b(s));
    rows
}
fn helper_with_header_b(s: &S) -> Vec<Row> {
    let mut rows = vec![Row::header("b", "d")];
    for p in &s.items {
        rows.push(Row::new(p.name.clone(), "d", None));
    }
    rows
}

fn fails_list_then_section(s: &S) -> Vec<Row> {
    let mut rows = vec![Row::header("a", "d")];
    for p in &s.items {
        rows.push(Row::new(p.name.clone(), "d", None));
    }
    rows.push(Row::header("b", "d"));
    rows.push(Row::new("x", "d", None));
    rows
}

fn fails_literal_row(s: &S) -> Vec<Row> {
    let mut rows = vec![Row {
        name: "On",
        on: s.on,
    }];
    for p in &s.items {
        rows.push(Row::new(p.name.clone(), "d", None));
    }
    rows
}

fn fails_mapped_by_name(s: &S) -> Vec<Row> {
    let mut rows = vec![
        Row::header("a", "d"),
        Row::new("x", "d", None),
        Row::header("b", "d"),
    ];
    rows.extend(s.items.iter().map(mapped_by_name_line));
    rows
}
fn mapped_by_name_line(p: &P) -> Row {
    Row::new(p.name.clone(), "d", None)
}

fn fails_mut_helper(s: &S) -> Vec<Row> {
    let mut rows = vec![
        Row::header("a", "d"),
        Row::new("x", "d", None),
        Row::header("b", "d"),
    ];
    mut_helper_fill(&mut rows, s);
    rows
}
fn mut_helper_fill(rows: &mut Vec<Row>, s: &S) {
    for p in &s.items {
        rows.push(Row::new(p.name.clone(), "d", None));
    }
}

fn fails_page_groups(s: &S) -> Page {
    let mut g = Group::new("a", "d");
    for p in &s.items {
        g.push(Row::new("x", p.name.clone()));
    }
    Page::new("t")
        .group(Group::new("b", "d").row(Row::new("y", "z")))
        .group(g)
}

fn fails_row_from_helper(s: &S) -> Vec<Row> {
    let mut rows = vec![row_from_helper_b(s)];
    rows.extend(s.items.iter().map(|p| Row::new(p.name.clone(), "d", None)));
    rows
}
fn row_from_helper_b(s: &S) -> Row {
    Row::new("state", "d", None)
}

fn fails_setting_opens_page(s: &S) -> Vec<Row> {
    let mut rows = vec![Row::new("Schedule", "d", Some(A::Open)).value(s.at).opens()];
    for p in &s.items {
        rows.push(Row::new(p.name.clone(), "d", None));
    }
    rows
}

fn fails_switch_beside_list(s: &S) -> Vec<Row> {
    let mut rows = vec![Row::new("On", "d", Some(A::Flip)).toggle(s.on)];
    for p in &s.items {
        rows.push(Row::new(p.name.clone(), "d", None));
    }
    rows
}

fn fails_through_helper(s: &S) -> Vec<Row> {
    let mut rows = vec![Row::header("a", "d"), Row::new("x", "d", None)];
    rows.push(Row::header("b", "d"));
    rows.extend(through_helper_b(s));
    rows
}
fn through_helper_b(s: &S) -> Vec<Row> {
    s.items
        .iter()
        .map(|p| Row::new(p.name.clone(), "d", None))
        .collect()
}

fn fails_two_headers_extend_map(s: &S) -> Vec<Row> {
    let mut rows = vec![
        Row::header("a", "d"),
        Row::new("x", "d", None),
        Row::header("b", "d"),
    ];
    rows.extend(s.items.iter().map(|p| Row::new(p.name.clone(), "d", None)));
    rows
}

fn fails_while_loop(s: &S) -> Vec<Row> {
    let mut rows = vec![
        Row::header("a", "d"),
        Row::new("x", "d", None),
        Row::header("b", "d"),
    ];
    let mut i = 0;
    while i < s.items.len() {
        let p = &s.items[i];
        rows.push(Row::new(p.name.clone(), "d", None));
        i += 1;
    }
    rows
}

fn fails_into(s: &S) -> Vec<Row> {
    let mut rows = vec![
        Row::header("a", "d"),
        Row::new("x", "d", None),
        Row::header("b", "d"),
    ];
    rows.extend(s.items.iter().map(Into::into));
    rows
}

fn fails_no_heading(s: &S) -> Vec<Row> {
    let mut rows = vec![
        Row::new("Dongle", "d", None),
        Row::new("Sync", "d", None).toggle(true),
    ];
    for p in &s.items {
        rows.push(Row::new(p.name.clone(), "d", None));
    }
    rows
}

fn fails_one_heading_mixed(s: &S) -> Vec<Row> {
    let mut rows = vec![
        Row::header("a", "d"),
        Row::new("Dongle", "d", None),
        Row::new("Sync", "d", None).toggle(true),
    ];
    rows.extend(s.items.iter().map(|p| Row::new(p.name.clone(), "d", None)));
    rows.push(Row::new("Unlink", "d", None));
    rows
}

fn fails_prebuilt_field(s: &S) -> Vec<Row> {
    let mut rows = vec![
        Row::header("a", "d"),
        Row::new("x", "d", None),
        Row::header("b", "d"),
    ];
    rows.extend(s.listed.clone());
    rows
}

fn fails_struct_literal(s: &S) -> Vec<Row> {
    let mut rows = vec![
        Row::header("a", "d"),
        Row::new("x", "d", None),
        Row::header("b", "d"),
    ];
    rows.extend(s.items.iter().map(|p| Row {
        label: p.name.clone(),
        ..Default::default()
    }));
    rows
}

fn fails_two_lists_one_heading(s: &S) -> Vec<Row> {
    let mut rows = vec![Row::header("a", "d")];
    rows.extend(
        s.sources
            .iter()
            .map(|p| Row::new(p.name.clone(), "d", None)),
    );
    rows.extend(s.items.iter().map(|p| Row::new(p.name.clone(), "d", None)));
    rows
}

fn fails_optional_list_and_switch(backups: Option<&[Backup]>) -> Vec<Row> {
    let Some(backups) = backups else {
        return vec![Row::header("b", "r")];
    };
    let mut rows = vec![Row::header("b", "s")];
    rows.extend(
        backups
            .iter()
            .map(|backup| Row::new(backup.name.clone(), "k", Some(Action::Open))),
    );
    rows.push(Row::new("Keep", "d", Some(Action::Keep)).toggle(true));
    rows
}
