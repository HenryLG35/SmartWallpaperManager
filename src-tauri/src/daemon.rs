//! Background daemon: 60s heartbeat that evaluates saved automation rules
//! and rotates a **per-monitor** OS wallpaper through decrypted temp files.
//!
//! Rules are loaded from `{app_data_dir}/.rules.json` each tick so a frontend
//! save takes effect without restarting. Matching `SetTags` actions are merged;
//! if none match, no rotation occurs.
//!
//! Vault originals are ciphertext. Each display gets its own scratch file
//! `{app_local_data_dir}/desktop/swm_preview_active_{index}.jpg`. `IDesktopWallpaper` is invoked
//! on this worker thread after `CoInitializeEx`. Orientation (`is_portrait`)
//! is passed into `get_random_wallpaper` so a vertical monitor prefers
//! taller images (with fallback if the library has none).
//!
//! The same wallpaper id is not re-applied on consecutive ticks *for that
//! monitor*. The frontend is notified with `active-wallpaper-changed`.
//!
//! The loop is cooperative. `stop_background_worker` flips a `watch` flag
//! (waking `tokio::select!` immediately) and aborts the task so Quit does
//! not wait out the remaining sleep. `app.exit(0)` then tears down the
//! Tauri runtime.

use std::collections::HashMap;
use std::sync::{Mutex, OnceLock};
use std::time::Duration;

use sysinfo::System;
use tauri::async_runtime::JoinHandle;
use tauri::{Emitter, Manager};
use tokio::sync::watch;

use crate::automation::rules::{collect_matching_tags, load_rules};
use crate::automation::sensors::get_current_context;
use crate::db;
use crate::os::wallpaper::{self as os_wallpaper, DesktopMonitor};
use crate::AppState;

const HEARTBEAT_SECS: u64 = 60;
const FALLBACK_MONITOR_KEY: &str = "*";

/// No renderer acknowledgement means no automatic dispatch. Never hold the
/// policy lock while waiting for IPC. A new transition invalidates the receipt.
async fn confirmed_safety(app: &tauri::AppHandle) -> Option<crate::runtime_policy::SafetyStatus> {
    let (check, rx) = app.state::<AppState>().policy.lock().ok()?.begin_check()?;
    app.emit("rotation-safety-check", check).ok()?;
    tokio::time::timeout(Duration::from_secs(3), rx)
        .await
        .ok()?
        .ok()?;
    Some(check.safety)
}

static SHUTDOWN: OnceLock<watch::Sender<bool>> = OnceLock::new();
static WORKER: Mutex<Option<JoinHandle<()>>> = Mutex::new(None);

/// Spawn the daemon loop. Safe to call once from `setup`.
pub fn start_background_worker(app_handle: tauri::AppHandle) {
    let (tx, mut rx) = watch::channel(false);
    let _ = SHUTDOWN.set(tx);

    let handle = tauri::async_runtime::spawn(async move {
        // Reuse one System so sysinfo does not reallocate the process table
        // on every tick.
        let mut sys = System::new();
        let mut last_applied: HashMap<String, String> = HashMap::new();
        loop {
            tokio::select! {
                _ = tokio::time::sleep(Duration::from_secs(HEARTBEAT_SECS)) => {
                    if *rx.borrow() {
                        break;
                    }
                    evaluate_tick(&app_handle, &mut sys, &mut last_applied).await;
                }
                changed = rx.changed() => {
                    if changed.is_err() || *rx.borrow() {
                        break;
                    }
                }
            }
        }
        println!("Daemon heartbeat stopped.");
    });

    if let Ok(mut slot) = WORKER.lock() {
        *slot = Some(handle);
    }
}

async fn evaluate_tick(
    app_handle: &tauri::AppHandle,
    sys: &mut System,
    last_applied: &mut HashMap<String, String>,
) {
    if app_handle
        .state::<AppState>()
        .policy
        .lock()
        .map(|p| p.paused)
        .unwrap_or(true)
    {
        return;
    }
    let rules = match load_rules(app_handle) {
        Ok(rules) => rules,
        Err(e) => {
            eprintln!("Daemon: failed to load .rules.json: {e}");
            return;
        }
    };
    if !rules.iter().any(|r| r.enabled) {
        return;
    }
    let context = get_current_context(sys);
    if !crate::automation::rules::has_matching_rules(&rules, &context) {
        return;
    }
    let (included_tags, excluded_tags) = collect_matching_tags(&rules, &context);
    let Ok(safety) = app_handle
        .state::<AppState>()
        .policy
        .lock()
        .map(|p| p.safety())
    else {
        return;
    };
    // Each Windows call owns its thread-local COM guard. Never hold one across await.
    let mut monitors = match os_wallpaper::get_desktop_monitors() {
        Ok(m) => m,
        Err(e) => {
            eprintln!("Daemon: get_desktop_monitors failed: {e}");
            Vec::new()
        }
    };
    os_wallpaper::fill_bounds_from_tauri(app_handle, &mut monitors);

    if monitors.is_empty() {
        rotate_one(
            app_handle,
            &included_tags,
            &excluded_tags,
            safety,
            None,
            None,
            last_applied,
        )
        .await;
        return;
    }

    for mon in &monitors {
        let portrait = if mon.width > 0 && mon.height > 0 {
            Some(mon.is_portrait)
        } else {
            None
        };
        rotate_one(
            app_handle,
            &included_tags,
            &excluded_tags,
            safety,
            Some(mon),
            portrait,
            last_applied,
        )
        .await;
    }
}

async fn rotate_one(
    app_handle: &tauri::AppHandle,
    included_tags: &[String],
    excluded_tags: &[String],
    safety: crate::runtime_policy::SafetyStatus,
    monitor: Option<&DesktopMonitor>,
    is_portrait: Option<bool>,
    last_applied: &mut HashMap<String, String>,
) {
    let monitor_key = monitor
        .map(|m| m.id.clone())
        .unwrap_or_else(|| FALLBACK_MONITOR_KEY.to_string());

    let picked = match db::open_connection(app_handle) {
        Ok(conn) => {
            if let Err(e) = db::init_db(&conn) {
                eprintln!("Daemon: init_db failed: {e}");
                None
            } else {
                match db::get_random_wallpaper(&conn, included_tags, excluded_tags, is_portrait) {
                    Ok(row) => row,
                    Err(e) => {
                        eprintln!("Daemon: get_random_wallpaper failed: {e}");
                        None
                    }
                }
            }
        }
        Err(e) => {
            eprintln!("Daemon: open_connection failed: {e}");
            None
        }
    };

    let Some(wallpaper) = picked else {
        println!("Daemon: no wallpaper for monitor {monitor_key}");
        return;
    };

    if last_applied.get(&monitor_key).map(String::as_str) == Some(wallpaper.id.as_str()) {
        println!(
            "Daemon: wallpaper '{}' already active on {monitor_key} — skip.",
            wallpaper.title
        );
        return;
    }

    // A receipt is single-use, including for multi-display ticks.
    if confirmed_safety(app_handle).await != Some(safety) {
        return;
    }
    let apply = crate::wallpaper::set_active_wallpaper_by_id(
        app_handle,
        &wallpaper.id,
        monitor.map(|m| m.id.as_str()),
        Some(safety),
    );

    match apply {
        Ok(()) => {
            last_applied.insert(monitor_key.clone(), wallpaper.id.clone());
            if let Err(e) = app_handle.emit("active-wallpaper-changed", &wallpaper.id) {
                eprintln!("Daemon: emit active-wallpaper-changed failed: {e}");
            }
        }
        Err(e) => {
            eprintln!(
                "Daemon: set wallpaper failed for {} on {monitor_key}: {e}",
                wallpaper.id
            );
        }
    }
}

/// Wake the heartbeat off its sleep and abort the task. Called from tray Quit
/// *before* `app.exit(0)` so the loop cannot outlive the process teardown.
pub fn stop_background_worker() {
    if let Some(tx) = SHUTDOWN.get() {
        let _ = tx.send(true);
    }
    if let Ok(mut slot) = WORKER.lock() {
        if let Some(handle) = slot.take() {
            handle.abort();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn shutdown_sender_wakes_watchers() {
        let (tx, rx) = watch::channel(false);
        assert!(!*rx.borrow());
        tx.send(true).unwrap();
        assert!(*rx.borrow());
    }
}
