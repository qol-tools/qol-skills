use super::*;

const TABLE: &[Binding<u8>] = &[Binding { id: "undo", when: |_| true }];

#[test]
fn builds() {
    Keymap::new(TABLE, &BTreeMap::new());
}
