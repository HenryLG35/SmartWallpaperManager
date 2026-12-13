use serde::Serialize;
use tokio::sync::oneshot;

#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
pub struct SafetyStatus {
    pub enabled: bool,
    pub revision: u64,
}

#[derive(Debug, Clone, Copy, Serialize)]
pub struct RotationCheck {
    pub id: u64,
    pub safety: SafetyStatus,
}

#[derive(Debug, Clone, Copy, Serialize)]
pub struct TrayLock {
    pub safety: SafetyStatus,
    pub prompt: bool,
}

/// Held through native application so pause/Safe Mode acknowledgements are barriers.
#[derive(Debug)]
pub struct RuntimePolicy {
    safety: SafetyStatus,
    next_check: u64,
    outstanding: Option<(RotationCheck, oneshot::Sender<()>)>,
    pub paused: bool,
    pub revision: u64,
}

impl Default for RuntimePolicy {
    fn default() -> Self {
        Self {
            safety: SafetyStatus {
                enabled: true,
                revision: 0,
            },
            next_check: 0,
            outstanding: None,
            paused: false,
            revision: 0,
        }
    }
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AutomationStatus {
    pub paused: bool,
    pub revision: u64,
}

impl RuntimePolicy {
    pub fn safety(&self) -> SafetyStatus {
        self.safety
    }

    // A lock always wins. Unlock only the exact locked state the UI acknowledged.
    pub fn set_safety(
        &mut self,
        enabled: bool,
        expected: Option<u64>,
    ) -> Result<SafetyStatus, String> {
        if !enabled && (!self.safety.enabled || expected != Some(self.safety.revision)) {
            return Err("Stale Safe Mode request".into());
        }
        self.outstanding = None;
        self.safety = SafetyStatus {
            enabled,
            revision: self.safety.revision + 1,
        };
        Ok(self.safety)
    }

    // Even a password prompt advances the lock revision. An older unlock
    // still in transit must not be able to undo a tray action.
    pub fn tray_lock(&mut self) -> Result<TrayLock, String> {
        let prompt = self.safety.enabled;
        let safety = self.set_safety(true, None)?;
        Ok(TrayLock { safety, prompt })
    }

    pub fn begin_check(&mut self) -> Option<(RotationCheck, oneshot::Receiver<()>)> {
        if self.paused {
            return None;
        }
        self.next_check += 1;
        let check = RotationCheck {
            id: self.next_check,
            safety: self.safety,
        };
        let (send, receive) = oneshot::channel();
        self.outstanding = Some((check, send));
        Some((check, receive))
    }

    pub fn confirm_check(&mut self, id: u64, revision: u64) -> Result<(), String> {
        if self.paused
            || !self.outstanding.as_ref().is_some_and(|(c, _)| {
                c.id == id && c.safety == self.safety && c.safety.revision == revision
            })
        {
            return Err("Rotation check expired".into());
        }
        let (_, send) = self.outstanding.take().ok_or("No pending check")?;
        send.send(()).map_err(|_| "Rotation check expired".into())
    }

    pub fn status(&self) -> AutomationStatus {
        AutomationStatus {
            paused: self.paused,
            revision: self.revision,
        }
    }

    pub fn check(&self, automatic: bool, eligible: bool, sensitive: bool) -> Result<(), String> {
        if automatic && self.paused {
            return Err("Native automation is paused".into());
        }
        if !eligible {
            return Err("Review and commit this wallpaper before applying it".into());
        }
        if automatic && sensitive {
            return Err("Sensitive media cannot rotate automatically".into());
        }
        if self.safety.enabled && sensitive {
            return Err("Safe Mode blocks this wallpaper".into());
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn stale_unlock_and_unconfirmed_rotation_are_rejected() {
        let mut p = RuntimePolicy::default();
        let (first, mut rx) = p.begin_check().unwrap();
        assert!(rx.try_recv().is_err());
        assert!(p.confirm_check(first.id, 1).is_err());
        let unlocked = p.set_safety(false, Some(0)).unwrap();
        assert!(!unlocked.enabled);
        assert!(rx.try_recv().is_err());
        let (second, mut rx) = p.begin_check().unwrap();
        assert!(p.confirm_check(first.id, unlocked.revision).is_err());
        p.confirm_check(second.id, unlocked.revision).unwrap();
        assert!(rx.try_recv().is_ok());
        assert!(p.confirm_check(second.id, unlocked.revision).is_err());
        let locked = p.set_safety(true, None).unwrap();
        assert_ne!(second.safety, locked);
        assert!(p.set_safety(false, Some(0)).is_err());
        assert!(p.safety().enabled);
        let (request, rx) = p.begin_check().unwrap();
        drop(rx);
        assert!(p.confirm_check(request.id, locked.revision).is_err());
        p.paused = true;
        assert!(p.begin_check().is_none());
    }

    #[test]
    fn pending_and_sensitive_media_fail_closed() {
        let mut p = RuntimePolicy::default();
        for automatic in [true, false] {
            assert!(p.check(automatic, false, false).is_err());
            assert!(p.check(automatic, true, true).is_err());
        }
        p.set_safety(false, Some(0)).unwrap();
        assert!(p.check(false, true, true).is_ok());
        assert!(p.check(true, true, true).is_err());
        assert!(p.check(true, true, false).is_ok());
        assert!(p.check(false, false, false).is_err());
    }
    #[test]
    fn tray_locks_without_a_listener_and_never_unlocks() {
        let mut p = RuntimePolicy::default();
        let unlocked = p.set_safety(false, Some(0)).unwrap();
        let (check, mut rx) = p.begin_check().unwrap();
        let locked = p.tray_lock().unwrap();
        // Drop the notification. Native state and the receiver already changed.
        assert!(!locked.prompt);
        assert!(p.safety().enabled);
        assert!(p.confirm_check(check.id, unlocked.revision).is_err());
        assert_eq!(rx.try_recv(), Err(oneshot::error::TryRecvError::Closed));
        let prompt = p.tray_lock().unwrap();
        assert!(prompt.prompt && prompt.safety.enabled);
        assert!(p.set_safety(false, Some(locked.safety.revision)).is_err());
        assert_eq!(p.safety(), prompt.safety);
    }

    #[test]
    fn pause_resume_status_share_the_application_gate() {
        let mut p = RuntimePolicy {
            paused: true,
            ..RuntimePolicy::default()
        };
        assert!(p.status().paused);
        assert!(p.check(true, true, false).is_err());
        assert!(p.check(false, true, false).is_ok());
        p.paused = false;
        assert!(!p.status().paused);
        assert!(p.check(true, true, false).is_ok());
    }
}
