pub struct SessionStore;

impl SessionStore {
    pub fn recover<M: HostMutation>(&self, owner: &str, residency: Residency) -> RestoreReport {
        self.drain_owner::<M>(owner, LifetimeGate::Both)
    }

    pub fn release_residency<M: HostMutation>(&self, owner: &str) -> RestoreReport {
        self.drain_owner::<M>(owner, LifetimeGate::Both)
    }

    fn drain_owner<M: HostMutation>(&self, owner: &str, gate: LifetimeGate) -> RestoreReport {
        RestoreReport::default()
    }
}

pub fn boot(store: &SessionStore) {
    store.recover::<Mutation>("tray", Residency::Portable);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn release_residency_restores_resident_records() {
        let store = SessionStore;
        let report = store.release_residency::<FakeMutation>("tests");
        assert_eq!(report.restored, 1);
    }
}
