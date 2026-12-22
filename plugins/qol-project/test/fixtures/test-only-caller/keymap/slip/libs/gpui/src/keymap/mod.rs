use std::collections::BTreeMap;

pub struct Binding<M: 'static> {
    pub id: &'static str,
    pub when: fn(&M) -> bool,
}

pub fn always<M>(_: &M) -> bool {
    true
}

pub struct Keymap<M: 'static> {
    table: &'static [Binding<M>],
}

impl<M: 'static> Keymap<M> {
    pub fn defaults(table: &'static [Binding<M>]) -> Self {
        Self::new(table, &BTreeMap::new())
    }

    pub fn new(table: &'static [Binding<M>], chosen: &BTreeMap<String, String>) -> Self {
        Self { table }
    }
}

#[cfg(test)]
mod tests;
