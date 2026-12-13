mod ai;
mod atomic_file;
mod automation;
mod commands;
mod daemon;
mod db;
mod error;
mod import;
mod library;
mod media;
mod os;
mod runtime_policy;
mod stats;
mod sync;
mod temporary;
mod wallpaper;

use std::sync::Mutex;

use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{Emitter, Manager, WindowEvent};

/// Safe Mode starts locked. Automatic rotation always excludes sensitive media.
pub struct AppState {
    pub policy: Mutex<runtime_policy::RuntimePolicy>,
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            Some(vec!["--minimized"]),
        ))
        // Custom scheme: Windows WebView2 serves this as
        // `http://vault-img.localhost/<file>`; macOS/Linux keep
        // `vault-img://localhost/<file>`. Responses always include
        // `Access-Control-Allow-Origin: *` because the page origin
        // (`http://localhost:15430` in dev, `https://tauri.localhost` in
        // prod) is cross-origin to that host.
        .register_uri_scheme_protocol(crate::media::VAULT_IMG_SCHEME, |ctx, request| {
            crate::media::handle_vault_img(ctx.app_handle(), request)
        })
        .setup(|app| {
            if app.config().identifier != "app.swm.publicpreview" {
                return Err("Unexpected application identifier".into());
            }
            app.manage(AppState {
                policy: Mutex::new(runtime_policy::RuntimePolicy::default()),
            });
            crate::daemon::start_background_worker(app.handle().clone());
            attach_system_tray(app)?;
            apply_launch_visibility(app);
            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                // Close-to-tray: keep the daemon + tray alive.
                api.prevent_close();
                let _ = window.hide();
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_system_stats,
            commands::set_active_wallpaper_by_id,
            commands::get_desktop_monitors,
            commands::save_automation_rules,
            library::get_library_snapshot,
            library::mutate_library,
            commands::run_ai_auto_tagger,
            commands::import_media,
            commands::load_automation_rules,
            commands::save_ai_inference,
            commands::get_ai_model_status,
            commands::set_safe_mode_state,
            commands::get_safe_mode_state,
            commands::confirm_rotation_check,
            commands::set_automation_paused,
            commands::get_automation_status,
            commands::enable_autostart,
            commands::disable_autostart,
            commands::is_autostart_enabled,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

fn attach_system_tray(app: &mut tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    let show = MenuItem::with_id(app, "show", "Show Dashboard", true, None::<&str>)?;
    let safe_mode = MenuItem::with_id(
        app,
        "safe_mode_toggle",
        "Toggle Safe Mode",
        true,
        None::<&str>,
    )?;
    let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&show, &safe_mode, &quit])?;

    let icon = app
        .default_window_icon()
        .cloned()
        .ok_or("default window icon is missing — cannot build the tray")?;

    let tray = TrayIconBuilder::new()
        .icon(icon)
        .menu(&menu)
        .tooltip("Smart Wallpaper Manager · Public Preview")
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "show" => show_main_window(app),
            "safe_mode_toggle" => {
                // Commit before notifying or restoring the window. No renderer
                // or password callback is needed to enforce a protective lock.
                let state = app.state::<AppState>();
                let result = state
                    .policy
                    .lock()
                    .map_err(|_| "Runtime policy unavailable".to_string())
                    .and_then(|mut policy| policy.tray_lock());
                if let Err(e) = &result {
                    eprintln!("Tray: Safe Mode lock failed: {e}");
                }
                if let Err(e) = app.emit("tray-safe-mode", result.ok()) {
                    eprintln!("Tray: Safe Mode notification failed: {e}");
                }
                show_main_window(app);
            }
            "quit" => {
                crate::daemon::stop_background_worker();
                app.exit(0);
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| match event {
            TrayIconEvent::DoubleClick { .. } => {
                show_main_window(tray.app_handle());
            }
            TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } => {
                show_main_window(tray.app_handle());
            }
            _ => {}
        })
        .build(app)?;

    // Dropping the tray removes it from the OS; keep it on the app state.
    app.manage(tray);
    Ok(())
}

fn show_main_window(app: &tauri::AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

/// True when the process was started with `--minimized` (Windows autostart
/// extra args from `tauri-plugin-autostart`).
fn launched_minimized() -> bool {
    args_include_minimized(std::env::args_os())
}

fn args_include_minimized<I, S>(args: I) -> bool
where
    I: IntoIterator<Item = S>,
    S: AsRef<std::ffi::OsStr>,
{
    args.into_iter().any(|a| a.as_ref() == "--minimized")
}

/// Boot launches stay in the tray. A normal double-click shows the dashboard.
fn apply_launch_visibility(app: &tauri::App) {
    if launched_minimized() {
        if let Some(window) = app.get_webview_window("main") {
            let _ = window.hide();
        }
        println!("Silent boot: tray + daemon (--minimized)");
    } else if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.set_focus();
    }
}

#[cfg(test)]
mod launch_flag_tests {
    use super::args_include_minimized;
    use std::ffi::OsString;

    #[test]
    fn detects_minimized_flag() {
        let args = [OsString::from("app.exe"), OsString::from("--minimized")];
        assert!(args_include_minimized(args));
    }

    #[test]
    fn ignores_unrelated_args() {
        let args = [OsString::from("app.exe"), OsString::from("--dev")];
        assert!(!args_include_minimized(args));
    }
}
