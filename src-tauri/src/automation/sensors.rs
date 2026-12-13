//! System-context sensors for the background daemon.
//!
//! Time comes from `chrono::Local`. Running processes come from `sysinfo`
//! (no extra OS bindings). Process names are lowercased so rules can match
//! `"design studio.exe"` regardless of how the OS capitalizes the exe.

use chrono::{Local, Timelike};
use std::ffi::OsStr;
use sysinfo::{ProcessesToUpdate, System};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SystemContext {
    /// Local hour in `0..=23`.
    pub current_hour: u32,
    pub minute_of_day: u32,
    /// Lowercased process names (e.g. `"design studio.exe"`, `"camera.exe"`).
    pub running_processes: Vec<String>,
}

/// Snapshot the local hour and the current process list.
///
/// Callers should reuse one `System` across ticks so sysinfo does not
/// reallocate its process table every minute.
pub fn get_current_context(sys: &mut System) -> SystemContext {
    let now = Local::now();
    let current_hour = now.hour();
    sys.refresh_processes(ProcessesToUpdate::All, true);
    let running_processes: Vec<String> = sys
        .processes()
        .values()
        .map(|p| process_name_key(p.name()))
        .collect();
    SystemContext {
        current_hour,
        minute_of_day: current_hour * 60 + now.minute(),
        running_processes,
    }
}

/// True when any running process matches `exe` (case-insensitive).
/// `exe` may be a full name (`"design studio.exe"`) or a substring.
pub fn is_process_running(context: &SystemContext, exe: &str) -> bool {
    let needle = exe.to_lowercase();
    context
        .running_processes
        .iter()
        .any(|name| name == &needle || name.contains(&needle))
}

pub fn process_name_key(name: &OsStr) -> String {
    name.to_string_lossy().to_lowercase()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::ffi::OsString;

    #[test]
    fn process_name_key_lowercases() {
        assert_eq!(
            process_name_key(OsString::from("Design Studio.exe").as_os_str()),
            "design studio.exe"
        );
        assert_eq!(
            process_name_key(OsString::from("camera.exe").as_os_str()),
            "camera.exe"
        );
    }

    #[test]
    fn is_process_running_matches_substring() {
        let ctx = SystemContext {
            current_hour: 21,
            minute_of_day: 1260,
            running_processes: vec!["browser.exe".into(), "design studio.exe".into()],
        };
        assert!(is_process_running(&ctx, "design studio.exe"));
        assert!(is_process_running(&ctx, "Design Studio.exe"));
        assert!(!is_process_running(&ctx, "camera.exe"));
    }

    #[test]
    fn live_hour_is_in_range() {
        let mut sys = System::new();
        let ctx = get_current_context(&mut sys);
        assert!(ctx.current_hour <= 23);
    }
}
