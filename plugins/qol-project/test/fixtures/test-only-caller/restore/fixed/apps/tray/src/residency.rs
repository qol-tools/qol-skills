use qol_host_session::SessionStore;

pub fn turn_residency_off(store: &SessionStore, owner: &str) {
    let report = store.release_residency::<Mutation>(owner);
    log::info!("restored {} records for {owner}", report.restored);
}
