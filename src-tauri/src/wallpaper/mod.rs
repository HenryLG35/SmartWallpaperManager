use std::path::Path;

use crate::error::{AppError, AppResult};
use crate::os::wallpaper as os_wallpaper;
use crate::runtime_policy::{RuntimePolicy, SafetyStatus};

pub mod policy;

/// The only domain entry point that calls OS wallpaper setters.
pub fn set_active_wallpaper_by_id(
    app: &tauri::AppHandle,
    wallpaper_id: &str,
    monitor_id: Option<&str>,
    automatic: Option<SafetyStatus>,
) -> AppResult<()> {
    use tauri::Manager;
    let state = app.state::<crate::AppState>();
    let guard = state
        .policy
        .lock()
        .map_err(|_| AppError::Internal("Runtime policy unavailable".into()))?;
    let conn = crate::db::open_connection(app).map_err(|e| AppError::Internal(e.to_string()))?;

    // Keep the same guard through rule evaluation, preparation and OS dispatch.
    dispatch_checked(
        &conn,
        wallpaper_id,
        &guard,
        automatic,
        || {
            use crate::automation::rules::{collect_matching_tags, has_matching_rules, load_rules};
            let rules = load_rules(app).map_err(AppError::Internal)?;
            let context =
                crate::automation::sensors::get_current_context(&mut sysinfo::System::new());
            if !has_matching_rules(&rules, &context) {
                return Err(AppError::Internal("No matching rotation rule".into()));
            }
            Ok(collect_matching_tags(&rules, &context))
        },
        |path| apply_to_desktop(app, path, monitor_id),
    )
}

fn dispatch_checked(
    conn: &rusqlite::Connection,
    wallpaper_id: &str,
    guard: &RuntimePolicy,
    automatic: Option<SafetyStatus>,
    current_rules: impl FnOnce() -> AppResult<(Vec<String>, Vec<String>)>,
    dispatch: impl FnOnce(&Path) -> AppResult<()>,
) -> AppResult<()> {
    let row = policy::check(conn, wallpaper_id, guard, automatic.is_some())
        .map_err(AppError::Internal)?;
    if let Some(confirmed) = automatic {
        if confirmed != guard.safety() {
            return Err(AppError::Internal(
                "Safe Mode changed during selection".into(),
            ));
        }
        let (include, exclude) = current_rules()?;
        if crate::db::rotation_candidate(conn, &include, &exclude, None, Some(wallpaper_id))?
            .is_none()
        {
            return Err(AppError::Internal(
                "Wallpaper no longer matches the rotation rules".into(),
            ));
        }
    }
    let path = Path::new(&row.path);
    if crate::media::is_video_path(path) {
        return Err(AppError::Internal(
            "Only still images can be applied".into(),
        ));
    }
    dispatch(path)
}

fn apply_to_desktop(
    app: &tauri::AppHandle,
    path: &Path,
    monitor_id: Option<&str>,
) -> AppResult<()> {
    if cfg!(test) || std::env::var_os("SWM_PREVIEW_NO_WALLPAPER").is_some() {
        return Err(AppError::Internal("Desktop changes disabled".into()));
    }
    let temp = crate::media::materialize_active_wallpaper(app, path, monitor_slot(monitor_id))
        .map_err(AppError::Internal)?;
    match monitor_id.filter(|id| !id.is_empty()) {
        Some(id) => os_wallpaper::set_wallpaper_for_monitor(id, &temp),
        None => os_wallpaper::set_wallpaper_all_monitors(&temp),
    }
}

fn monitor_slot(monitor_id: Option<&str>) -> Option<usize> {
    let id = monitor_id.filter(|s| !s.is_empty())?;
    os_wallpaper::get_monitor_ids()
        .ok()?
        .iter()
        .position(|m| m == id)
}

#[cfg(test)]
mod tests {
    use super::*;
    use rusqlite::Connection;

    fn library() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        crate::db::init_db(&conn).unwrap();
        conn.execute_batch(
            "INSERT INTO wallpapers(id,path,filename,hash,rotation_eligible)
             VALUES ('one','one.jpg','one.jpg','one',1);
             INSERT INTO tags(id,name,category,is_sensitive) VALUES ('t','coast','descriptory',0);
             INSERT INTO tag_assignments(wallpaper_id,tag_id) VALUES ('one','t');",
        )
        .unwrap();
        conn
    }

    fn simulate(
        conn: &Connection,
        policy: &RuntimePolicy,
        receipt: Option<SafetyStatus>,
        calls: &mut usize,
    ) -> AppResult<()> {
        dispatch_checked(
            conn,
            "one",
            policy,
            receipt,
            || Ok((vec!["coast".into()], vec![])),
            |path| {
                assert_eq!(path, Path::new("one.jpg"));
                *calls += 1;
                Ok(())
            },
        )
    }

    #[test]
    fn undelivered_lock_cannot_allow_sensitive_dispatch_before_or_after_confirmation() {
        for consumed in [false, true] {
            let conn = library();
            let mut policy = RuntimePolicy::default();
            let unlocked = policy.set_safety(false, Some(0)).unwrap();
            let selected = crate::db::get_random_wallpaper(&conn, &[], &[], None)
                .unwrap()
                .unwrap();
            assert_eq!(selected.id, "one");
            let (check, mut rx) = policy.begin_check().unwrap();
            let confirm =
                |p: &mut RuntimePolicy| p.confirm_check(check.id, check.safety.revision).unwrap();
            if consumed {
                confirm(&mut policy);
                rx.try_recv().unwrap();
            }
            // The UI's lock never reaches Rust. Simulate a newly restricted
            // selection while the reply is outstanding or already consumed.
            conn.execute("UPDATE tags SET is_sensitive=1", []).unwrap();
            if !consumed {
                confirm(&mut policy);
                rx.try_recv().unwrap();
            }
            assert_eq!(policy.safety(), unlocked);
            assert!(policy.confirm_check(check.id, unlocked.revision).is_err());
            assert!(crate::db::get_random_wallpaper(&conn, &[], &[], None)
                .unwrap()
                .is_none());
            let mut calls = 0;
            assert!(simulate(&conn, &policy, Some(check.safety), &mut calls).is_err());
            assert_eq!(calls, 0);
            // Manual requests retain their distinct, native lock requirement.
            simulate(&conn, &policy, None, &mut calls).unwrap();
            policy.tray_lock().unwrap();
            assert!(simulate(&conn, &policy, None, &mut calls).is_err());
            assert_eq!(calls, 1);
        }
    }

    #[test]
    fn ordinary_rotation_works_in_both_states_and_tray_revokes_a_consumed_receipt() {
        let conn = library();
        let mut policy = RuntimePolicy::default();
        let mut calls = 0;
        for unlocked in [false, true] {
            if unlocked {
                policy
                    .set_safety(false, Some(policy.safety().revision))
                    .unwrap();
            }
            let (check, mut rx) = policy.begin_check().unwrap();
            policy
                .confirm_check(check.id, check.safety.revision)
                .unwrap();
            rx.try_recv().unwrap();
            simulate(&conn, &policy, Some(check.safety), &mut calls).unwrap();
        }
        let (check, mut rx) = policy.begin_check().unwrap();
        policy
            .confirm_check(check.id, check.safety.revision)
            .unwrap();
        rx.try_recv().unwrap();
        policy.tray_lock().unwrap();
        assert!(simulate(&conn, &policy, Some(check.safety), &mut calls).is_err());
        assert_eq!(calls, 2);
    }
}
