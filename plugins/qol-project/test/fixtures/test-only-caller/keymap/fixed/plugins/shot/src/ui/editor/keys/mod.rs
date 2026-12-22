use qol_gpui::keymap::Keymap;

pub fn open(defaults: &Settings) -> Keymap<Mode> {
    let always = defaults.always;
    log::debug!("always on top: {always}");
    Keymap::new(EDITOR_KEYS, &defaults.keys)
}
