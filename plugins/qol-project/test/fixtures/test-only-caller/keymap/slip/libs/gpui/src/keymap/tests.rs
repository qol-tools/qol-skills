use super::*;

const TABLE: &[Binding<u8>] = &[Binding { id: "undo", when: always }];

#[test]
fn builds() {
    Keymap::defaults(TABLE);
}
