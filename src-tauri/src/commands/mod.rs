use crate::ai::tagger::Wd14Prediction;
use crate::ai::ModelStatus;
use crate::stats::SystemStats;
use serde::Deserialize;
use tauri::Manager;

#[tauri::command]
pub fn get_system_stats() -> Result<SystemStats, String> {
    crate::stats::collect().map_err(Into::into)
}

/// Set the desktop wallpaper by SQLite row id. Decrypts vault ciphertext to
/// a per-monitor temp JPEG before calling `IDesktopWallpaper`.
#[tauri::command]
pub async fn set_active_wallpaper_by_id(
    app: tauri::AppHandle,
    wallpaper_id: String,
    monitor_id: Option<String>,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        crate::wallpaper::set_active_wallpaper_by_id(
            &app,
            &wallpaper_id,
            monitor_id.as_deref(),
            None,
        )
        .map_err(Into::<String>::into)
    })
    .await
    .map_err(crate::library::err)?
}

#[tauri::command]
pub fn get_desktop_monitors(
    app: tauri::AppHandle,
) -> Result<Vec<crate::os::wallpaper::DesktopMonitor>, String> {
    let mut monitors =
        crate::os::wallpaper::get_desktop_monitors().map_err(Into::<String>::into)?;
    crate::os::wallpaper::fill_bounds_from_tauri(&app, &mut monitors);
    // WebView sessions may have a screen but no individual shell targets.
    // Bounds alone are useful for display, never for a per-monitor COM call.
    if monitors.is_empty() {
        for (index, display) in app
            .available_monitors()
            .map_err(crate::library::err)?
            .iter()
            .enumerate()
        {
            let size = display.size();
            monitors.push(crate::os::wallpaper::DesktopMonitor {
                id: String::new(),
                index: index as u32,
                width: size.width as i32,
                height: size.height as i32,
                is_portrait: size.height > size.width,
            });
        }
    }
    Ok(monitors)
}

/// Persist compiled daemon rules to `{app_data_dir}/.rules.json`.
#[tauri::command]
pub fn save_automation_rules(
    app: tauri::AppHandle,
    rules: Vec<crate::automation::rules::AutomationRule>,
) -> Result<(), String> {
    let state = app.state::<crate::AppState>();
    let _guard = state
        .policy
        .lock()
        .map_err(|_| "Runtime policy unavailable")?;
    crate::automation::rules::save_rules(&app, &rules)
}

#[tauri::command]
pub fn set_safe_mode_state(
    app: tauri::AppHandle,
    enabled: bool,
    expected_revision: Option<u64>,
) -> Result<crate::runtime_policy::SafetyStatus, String> {
    let state = app.state::<crate::AppState>();
    let mut guard = state
        .policy
        .lock()
        .map_err(|_| "Runtime policy unavailable")?;
    guard.set_safety(enabled, expected_revision)
}

#[tauri::command]
pub fn get_safe_mode_state(
    app: tauri::AppHandle,
) -> Result<crate::runtime_policy::SafetyStatus, String> {
    let state = app.state::<crate::AppState>();
    let guard = state
        .policy
        .lock()
        .map_err(|_| "Runtime policy unavailable")?;
    Ok(guard.safety())
}

#[tauri::command]
pub fn confirm_rotation_check(app: tauri::AppHandle, id: u64, revision: u64) -> Result<(), String> {
    let state = app.state::<crate::AppState>();
    let mut guard = state
        .policy
        .lock()
        .map_err(|_| "Runtime policy unavailable")?;
    guard.confirm_check(id, revision)
}

#[tauri::command]
pub fn get_automation_status(
    app: tauri::AppHandle,
) -> Result<crate::runtime_policy::AutomationStatus, String> {
    let state = app.state::<crate::AppState>();
    let policy = state
        .policy
        .lock()
        .map_err(|_| "Runtime policy unavailable")?;
    Ok(policy.status())
}

#[tauri::command]
pub fn set_automation_paused(
    app: tauri::AppHandle,
    paused: bool,
) -> Result<crate::runtime_policy::AutomationStatus, String> {
    use tauri::Emitter;
    let state = app.state::<crate::AppState>();
    let mut policy = state
        .policy
        .lock()
        .map_err(|_| "Runtime policy unavailable")?;
    policy.paused = paused;
    policy.revision += 1;
    let status = policy.status();
    // The command result remains authoritative if no renderer is listening.
    if let Err(e) = app.emit("automation-status-changed", &status) {
        eprintln!("Automation status event: {e}");
    }
    Ok(status)
}

/// Enable OS autostart (Windows Run key / macOS Launch Agent / Linux .desktop).
/// Boot launches receive `--minimized` from the plugin.
#[tauri::command]
pub fn enable_autostart(app: tauri::AppHandle) -> Result<(), String> {
    use tauri_plugin_autostart::ManagerExt;
    app.autolaunch().enable().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn disable_autostart(app: tauri::AppHandle) -> Result<(), String> {
    use tauri_plugin_autostart::ManagerExt;
    app.autolaunch().disable().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn is_autostart_enabled(app: tauri::AppHandle) -> Result<bool, String> {
    use tauri_plugin_autostart::ManagerExt;
    app.autolaunch().is_enabled().map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn run_ai_auto_tagger(
    app: tauri::AppHandle,
    wallpaper_id: String,
) -> Result<Wd14Prediction, String> {
    tauri::async_runtime::spawn_blocking(move || {
        static WORKER: std::sync::Mutex<()> = std::sync::Mutex::new(());
        let _worker = WORKER.try_lock().map_err(|_| "Tagger busy")?;
        let result = crate::ai::inference::predict(app.clone(), wallpaper_id.clone(), None)?;
        if result.is_sensitive {
            save_ai_inference(
                app,
                AiInferencePayload {
                    wallpaper_id,
                    tags: vec![],
                    is_sensitive: true,
                },
            )?;
        }
        Ok(result)
    })
    .await
    .map_err(crate::library::err)?
}

/// Report which inference assets are present in the resolved `ai_models`
/// directory, so the UI can show what still needs downloading before ONNX
/// sessions can be created.
#[tauri::command]
pub fn get_ai_model_status(app: tauri::AppHandle) -> Result<ModelStatus, String> {
    crate::ai::model_status(&app)
}

#[tauri::command]
pub async fn import_media(
    app: tauri::AppHandle,
    paths: Vec<String>,
    demo: bool,
) -> Result<crate::import::ImportReport, String> {
    tauri::async_runtime::spawn_blocking(move || {
        static BATCH: std::sync::Mutex<()> = std::sync::Mutex::new(());
        let _batch = BATCH.try_lock().map_err(|_| "Import already in progress")?;
        crate::import::import(app, paths, demo)
    })
    .await
    .map_err(crate::library::err)?
}

#[tauri::command]
pub fn load_automation_rules(
    app: tauri::AppHandle,
) -> Result<Vec<crate::automation::rules::AutomationRule>, String> {
    crate::automation::rules::load_rules(&app)
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiTagInput {
    pub name: String,
    #[serde(default)]
    pub kind: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiInferencePayload {
    pub wallpaper_id: String,
    #[serde(default)]
    pub tags: Vec<AiTagInput>,
    #[serde(default)]
    pub is_sensitive: bool,
}

/// Persist accepted WD14 suggestions into SQLite `tags` + `tag_assignments`.
///
/// General/character labels are upserted as descriptory / fictionalCharacter
/// rows with `is_sensitive = 0`. If the rating head flagged the image, a
/// dedicated sentinel tag (`tag-wd14-sensitive`) is also assigned with
/// `is_sensitive = 1`. That keeps "blue_hair" from becoming a global Safe
/// Mode tripwire while still giving `wallpaperHasSensitiveContent` a tag
/// to match.
#[tauri::command]
pub fn save_ai_inference(app: tauri::AppHandle, payload: AiInferencePayload) -> Result<(), String> {
    let state = app.state::<crate::AppState>();
    let _guard = state
        .policy
        .lock()
        .map_err(|_| "Runtime policy unavailable")?;
    let conn = crate::db::open_connection(&app).map_err(|e| e.to_string())?;

    persist_ai_inference(&conn, payload)
}

pub(crate) fn persist_ai_inference(
    conn: &rusqlite::Connection,
    payload: AiInferencePayload,
) -> Result<(), String> {
    let wallpaper = crate::db::find_wallpaper_by_id(conn, &payload.wallpaper_id)
        .map_err(|e| e.to_string())?
        .ok_or_else(|| {
            format!(
                "Cannot persist AI tags — wallpaper {} is not in SQLite (ingest first)",
                payload.wallpaper_id
            )
        })?;

    let tx = conn.unchecked_transaction().map_err(|e| e.to_string())?;

    for tag in &payload.tags {
        let name = tag.name.trim();
        if name.is_empty() {
            continue;
        }
        let category = if tag.kind.as_deref() == Some("character") {
            "fictionalCharacter"
        } else {
            "descriptory"
        };
        let row = crate::db::Tag {
            id: crate::ai::tag_identity::resolve_wd14_tag_id(&tx, name)?,
            name: name.to_string(),
            category: category.to_string(),
            is_sensitive: false,
        };
        crate::db::upsert_tag(&tx, &row).map_err(|e| e.to_string())?;
        crate::db::insert_assignment(&tx, &wallpaper.id, &row.id).map_err(|e| e.to_string())?;
    }

    if payload.is_sensitive {
        let sentinel = crate::db::Tag {
            id: crate::ai::tag_identity::SENSITIVE_SENTINEL_ID.to_string(),
            name: "sensitive".to_string(),
            category: "descriptory".to_string(),
            is_sensitive: true,
        };
        crate::db::upsert_tag(&tx, &sentinel).map_err(|e| e.to_string())?;
        crate::db::insert_assignment(&tx, &wallpaper.id, &sentinel.id)
            .map_err(|e| e.to_string())?;
    }

    tx.commit().map_err(|e| e.to_string())?;
    Ok(())
}
