use std::collections::BTreeMap;

pub struct Binding<M: 'static> {
    pub id: &'static str,
    pub when: fn(&M) -> bool,
}

pub struct Keymap<M: 'static> {
    table: &'static [Binding<M>],
}

impl<M: 'static> Keymap<M> {
    pub fn new(table: &'static [Binding<M>], chosen: &BTreeMap<String, String>) -> Self {
        Self { table }
    }
}

#[cfg(test)]
mod tests;
