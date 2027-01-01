use qol_config::pages::{Group, Page, Row};
use qol_gpui::settings_panel::SettingsRow;

fn passes_add_or_field(s: &S) -> Vec<Row> {
    let mut rows = vec![if s.naming {
        Row::new(RowKind::Field, "n", None)
    } else {
        Row::new(RowKind::Add, "+", None)
    }];
    rows.extend(s.items.iter().map(|p| Row::new(p.name.clone(), "d", None)));
    rows
}

fn passes_add_row_typing(s: &S) -> Vec<Row> {
    let mut rows = vec![Row::header("a", "d")];
    for p in &s.items {
        rows.push(Row::new(p.name.clone(), "d", None));
    }
    rows.push(if s.naming {
        Row::new("New", "d", Some(A::New)).value(V::Name)
    } else {
        Row::new("New", "d", Some(A::New))
    });
    rows
}

fn passes_bound_command(s: &S) -> Page {
    let mut g = Group::new("a", "d");
    for p in &s.items {
        g.push(Row::new("x", p.name.clone()));
    }
    let log = Row::new("l", "Log");
    g.push(log.press());
    Page::new("t").group(g)
}

fn passes_command_after_list(s: &S) -> Vec<Row> {
    let mut rows = vec![Row::header("a", "d")];
    for p in &s.items {
        rows.push(Row::new(p.name.clone(), "d", None));
    }
    rows.push(Row::new("Unlink", "d", Some(A::Unlink)).chip(W));
    rows
}

fn passes_commands_each_side(s: &S) -> Vec<Row> {
    let mut rows = vec![Row::new("Link", "d", Some(A::Link))];
    rows.extend(s.items.iter().map(|p| Row::new(p.name.clone(), "d", None)));
    rows.push(Row::new("Decline", "d", Some(A::No)));
    rows
}

fn passes_count_not_rows(s: &S) -> Vec<Row> {
    let n: usize = s.items.iter().map(|p| p.size).sum();
    vec![
        Row::header("a", "d"),
        Row::new("x", n, None),
        Row::header("b", "d"),
        Row::new("y", "d", None),
    ]
}

fn passes_draws_rows(rows: &[Row]) -> Vec<AnyElement> {
    rows.iter().map(|row| draws_rows_b(row)).collect()
}
fn draws_rows_b(row: &Row) -> AnyElement {
    match row {
        Row::H => SettingsGroupHeader::new("a", None, k).into_any_element(),
        _ => SettingsRow::setting("x", k).into_any_element(),
    }
}

fn passes_empty_stand_in(s: &S) -> Vec<Row> {
    let mut rows = vec![Row::header("a", "d")];
    if s.items.is_empty() {
        rows.push(Row::new("none", "d", None));
    }
    for p in &s.items {
        rows.push(Row::new(p.name.clone(), "d", None));
    }
    rows
}

fn passes_find_one(s: &S) -> Vec<Row> {
    let p = s.items.iter().find(|p| p.on).unwrap();
    vec![
        Row::header("a", "d"),
        Row::new(p.name.clone(), "d", None),
        Row::header("b", "d"),
        Row::new("y", "d", None),
    ]
}

fn passes_fixed_form(s: &S) -> Vec<Row> {
    let mut rows = vec![
        Row::header("a", "d"),
        Row::new("x", "d", None),
        Row::header("b", "d"),
        Row::new("y", "d", None).opens(),
    ];
    if s.on {
        rows.push(Row::header("c", "d"));
        rows.push(Row::new("z", "d", None));
    }
    rows
}

fn passes_header_per_item(s: &S) -> Vec<Row> {
    let mut rows = Vec::new();
    for g in &s.groups {
        rows.push(Row::header(g.name.clone(), "d"));
        rows.push(Row::new("x", "d", None));
    }
    rows
}

const KINDS: [K; 3] = [K::A, K::B, K::C];
fn passes_known_set() -> Vec<Row> {
    let mut rows = vec![
        Row::header("a", "d"),
        Row::new("x", "d", None),
        Row::header("b", "d"),
    ];
    for p in KINDS {
        rows.push(Row::new(p.name.clone(), "d", None));
    }
    rows
}

fn passes_not_empty_guard(s: &S) -> Vec<Row> {
    let mut rows = Vec::new();
    if !s.items.is_empty() {
        rows.push(Row::new("Remove all", "d", None));
    }
    for p in &s.items {
        rows.push(Row::new(p.name.clone(), "d", None));
    }
    rows
}

fn passes_one_per_branch(s: &S) -> Vec<Row> {
    if s.items.is_empty() {
        return vec![Row::header("a", "d"), Row::new("x", "d", None)];
    }
    let mut rows = vec![Row::header("b", "d")];
    for p in &s.items {
        rows.push(Row::new(p.name.clone(), "d", None));
    }
    rows
}

fn passes_only_list(s: &S) -> Vec<Row> {
    let mut rows = vec![Row::header("a", "d")];
    rows.extend(s.items.iter().map(|p| Row::new(p.name.clone(), "d", None)));
    rows.push(Row::add("Add", "d", None));
    rows
}

fn passes_other_collection_guard(s: &S) -> Vec<Row> {
    let mut rows = Vec::new();
    if s.other.is_empty() {
        rows.push(Row::new("x", "d", None));
    }
    for p in &s.items {
        rows.push(Row::new(p.name.clone(), "d", None));
    }
    rows
}

fn passes_page_per_item(s: &S) -> Pages {
    let mut all = Pages::new("r");
    all.insert(
        "r",
        Page::new("t")
            .group(Group::new("a", "d").row(Row::new("x", "y").open("l")))
            .group(Group::new("b", "d")),
    );
    for p in &s.items {
        all.insert(
            p.id,
            Page::new(p.name)
                .group(Group::new("a", "d"))
                .group(Group::new("b", "d").row(Row::new("x", "y"))),
        );
    }
    all
}

const N: usize = 6;
fn passes_pager(s: &S) -> Vec<Row> {
    let mut rows = vec![Row::header("a", "d")];
    for p in s.items.iter().take(N) {
        rows.push(Row::new(p.name.clone(), "d", None));
    }
    if s.items.len() > N {
        rows.push(Row::new("more", "d", None));
    }
    rows
}

fn passes_stacked_pages(&self) -> AnyElement {
    let under = self.stacked_pages_list();
    let over = div()
        .child(SettingsGroupHeader::new("b", None, k))
        .child(SettingsRow::setting("x", k));
    deck::render(k, over, under)
}
fn stacked_pages_list(&self) -> AnyElement {
    let mut body = div().child(SettingsGroupHeader::new("a", None, k));
    for p in &self.items {
        body = body.child(SettingsRow::setting(p.id, k));
    }
    body.into_any_element()
}

fn passes_only_list_again(s: &S) -> Vec<Row> {
    let mut rows = vec![Row::header("a", "d")];
    rows.extend(s.items.iter().map(|p| Row::new(p.name.clone(), "d", None)));
    rows.push(Row::new("Add", "d", Some(A::Go)));
    rows
}

fn passes_add_row_own_heading(s: &S) -> Vec<Row> {
    let mut rows = vec![
        Row::header("pairing", "d"),
        Row::new("Pair a phone", "d", Some(A::Go)),
        Row::header("phones", "d"),
    ];
    for p in &s.items {
        rows.push(Row::new(p.name.clone(), "d", None));
    }
    rows
}

fn passes_confirm_page(s: &S) -> Vec<Row> {
    let mut rows = vec![Row::header("before you install", "d")];
    for p in &s.items {
        rows.push(Row::new(p.name.clone(), "d", None));
    }
    rows.push(Row::header("choose", "d"));
    rows.push(Row::new("Install", "d", Some(A::Go)));
    rows
}

fn passes_error_then_list(s: &S) -> Vec<Row> {
    let mut rows = Vec::new();
    if let Some(e) = &s.error {
        rows.push(Row::header("problems", "d"));
        rows.push(Row::new("error", e.clone(), None));
    }
    rows.push(Row::header("things", "d"));
    for p in &s.items {
        rows.push(Row::new(p.name.clone(), "d", None));
    }
    rows
}

fn passes_fixed_vec_binding(s: &S) -> Vec<Row> {
    let facts = [("Host", &s.host), ("IP", &s.ip)];
    let mut rows = vec![
        Row::header("a", "d"),
        Row::new("x", "d", None),
        Row::header("b", "d"),
    ];
    for (k, v) in facts {
        rows.push(Row::new(k, v.clone(), None));
    }
    rows
}

fn passes_one_list_two_categories(s: &S) -> Vec<Row> {
    let (x, y): (Vec<&E>, Vec<&E>) = s.skips.iter().partition(|e| e.on);
    let mut rows = vec![Row::header("never", "d")];
    rows.extend(x.iter().map(|p| Row::new(p.name.clone(), "d", None)));
    rows.push(Row::header("this version", "d"));
    rows.extend(y.iter().map(|p| Row::new(p.name.clone(), "d", None)));
    rows
}

fn passes_platform_set() -> Vec<K> {
    vec![K::A, K::B]
}
fn platform_set_a() -> Vec<Row> {
    let mut rows = vec![
        Row::header("a", "d"),
        Row::new("x", "d", None),
        Row::header("b", "d"),
    ];
    for p in passes_platform_set() {
        rows.push(Row::new(p.name.clone(), "d", None));
    }
    rows
}

fn passes_optional_list(backups: Option<&[Backup]>) -> Vec<Row> {
    let Some(backups) = backups else {
        return vec![Row::header("b", "r")];
    };
    let mut rows = vec![Row::header("b", "s")];
    rows.extend(
        backups
            .iter()
            .map(|backup| Row::new(backup.name.clone(), "k", Some(Action::Open))),
    );
    rows
}
