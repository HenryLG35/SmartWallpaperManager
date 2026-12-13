//! Native wallpaper control via `IDesktopWallpaper` (Windows 8+).
//!
//! The generic `wallpaper` crate only sets a single SPI_SETDESKWALLPAPER image.
//! This module talks to COM so each monitor can receive a different decrypted
//! JPEG. `CoInitializeEx` **must** run on the thread that calls these APIs
//! (the daemon heartbeat is a tokio worker; Tauri commands are too).

use std::cell::Cell;
use std::marker::PhantomData;
use std::path::Path;

use serde::Serialize;

use crate::error::{AppError, AppResult};

thread_local! {
    static COM_DEPTH: Cell<u32> = const { Cell::new(0) };
}

/// One connected display as reported by `IDesktopWallpaper`.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopMonitor {
    /// Device path from `GetMonitorDevicePathAt` (pass to `SetWallpaper`).
    pub id: String,
    pub index: u32,
    pub width: i32,
    pub height: i32,
    pub is_portrait: bool,
}

pub struct ComGuard {
    should_uninit: bool,
    // Keep the guard on the thread that initialized COM.
    _not_send: PhantomData<*const ()>,
}

impl Drop for ComGuard {
    fn drop(&mut self) {
        COM_DEPTH.with(|d| {
            d.set(d.get().saturating_sub(1));
        });
        // Never CoUninitialize: the daemon and Tauri commands share thread-pool
        // workers. Unwinding COM here would break the next caller on this thread.
        let _ = self.should_uninit;
    }
}

/// Height strictly greater than width counts as portrait. Squares are landscape.
pub fn is_portrait_size(width: i32, height: i32) -> bool {
    height.abs() > width.abs()
}

/// Track nested calls on this worker. Pooled threads keep COM initialized
/// between tasks. COM marshals calls if the thread already uses the MTA.
pub fn init_com() -> AppResult<ComGuard> {
    let depth = COM_DEPTH.with(|d| d.get());
    if depth > 0 {
        COM_DEPTH.with(|d| d.set(depth + 1));
        return Ok(ComGuard {
            should_uninit: false,
            _not_send: PhantomData,
        });
    }

    #[cfg(windows)]
    {
        use windows::core::HRESULT;
        use windows::Win32::System::Com::{CoInitializeEx, COINIT_APARTMENTTHREADED};

        const RPC_E_CHANGED_MODE: HRESULT = HRESULT(0x8001_0106_u32 as i32);

        match unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED) }.ok() {
            Ok(()) => {
                COM_DEPTH.with(|d| d.set(1));
                Ok(ComGuard {
                    should_uninit: false,
                    _not_send: PhantomData,
                })
            }
            Err(err) if err.code() == RPC_E_CHANGED_MODE => {
                COM_DEPTH.with(|d| d.set(1));
                Ok(ComGuard {
                    should_uninit: false,
                    _not_send: PhantomData,
                })
            }
            Err(err) => Err(AppError::Internal(format!("CoInitializeEx failed: {err}"))),
        }
    }
    #[cfg(not(windows))]
    {
        COM_DEPTH.with(|d| d.set(1));
        Ok(ComGuard {
            should_uninit: false,
            _not_send: PhantomData,
        })
    }
}

/// Device paths for every monitor Windows is currently driving.
pub fn get_monitor_ids() -> AppResult<Vec<String>> {
    Ok(get_desktop_monitors()?.into_iter().map(|m| m.id).collect())
}

/// Monitor ids plus pixel bounds / orientation (`GetMonitorRECT`).
pub fn get_desktop_monitors() -> AppResult<Vec<DesktopMonitor>> {
    #[cfg(windows)]
    {
        with_desktop(|desktop| unsafe { collect_monitors(desktop) })
    }
    #[cfg(not(windows))]
    {
        Ok(Vec::new())
    }
}

/// Point one monitor at a plaintext image path (JPEG/PNG/BMP).
pub fn set_wallpaper_for_monitor(monitor_id: &str, path: &Path) -> AppResult<()> {
    set_wallpaper_impl(Some(monitor_id), path)
}

/// Same image on every monitor (`SetWallpaper(NULL, ...)`).
pub fn set_wallpaper_all_monitors(path: &Path) -> AppResult<()> {
    set_wallpaper_impl(None, path)
}

fn set_wallpaper_impl(monitor_id: Option<&str>, path: &Path) -> AppResult<()> {
    if cfg!(test) || std::env::var_os("SWM_PREVIEW_NO_WALLPAPER").is_some() {
        return Err(AppError::Internal(
            "Wallpaper changes disabled for this session".into(),
        ));
    }
    if !path.exists() {
        return Err(AppError::NotFound(format!(
            "Wallpaper file not found: {}",
            path.display()
        )));
    }
    let os_path = os_wallpaper_path(path)?;

    #[cfg(windows)]
    {
        with_desktop(|desktop| unsafe { apply_wallpaper(desktop, monitor_id, &os_path) })
    }
    #[cfg(not(windows))]
    {
        let _ = (monitor_id, os_path);
        Err(AppError::Internal(
            "IDesktopWallpaper is only available on Windows".into(),
        ))
    }
}

/// IDesktopWallpaper may reject extended-length paths on Windows.
fn os_wallpaper_path(path: &Path) -> AppResult<String> {
    let abs = if path.is_absolute() {
        path.to_path_buf()
    } else {
        std::env::current_dir()?.join(path)
    };
    Ok(abs.to_string_lossy().into_owned())
}

#[cfg(windows)]
fn with_desktop<F, T>(f: F) -> AppResult<T>
where
    F: FnOnce(&windows::Win32::UI::Shell::IDesktopWallpaper) -> AppResult<T>,
{
    use windows::Win32::System::Com::{CoCreateInstance, CLSCTX_ALL};
    use windows::Win32::UI::Shell::{DesktopWallpaper, IDesktopWallpaper};

    let _com = init_com()?;
    let desktop: IDesktopWallpaper = unsafe {
        CoCreateInstance(&DesktopWallpaper, None, CLSCTX_ALL).map_err(|e| {
            AppError::Internal(format!("CoCreateInstance(IDesktopWallpaper) failed: {e}"))
        })?
    };
    f(&desktop)
}

#[cfg(windows)]
unsafe fn collect_monitors(
    desktop: &windows::Win32::UI::Shell::IDesktopWallpaper,
) -> AppResult<Vec<DesktopMonitor>> {
    use windows::Win32::System::Com::CoTaskMemFree;

    let count = desktop
        .GetMonitorDevicePathCount()
        .map_err(|e| AppError::Internal(format!("GetMonitorDevicePathCount failed: {e}")))?;

    let mut out = Vec::with_capacity(count as usize);
    for index in 0..count {
        let raw = desktop.GetMonitorDevicePathAt(index).map_err(|e| {
            AppError::Internal(format!("GetMonitorDevicePathAt({index}) failed: {e}"))
        })?;
        if raw.is_null() {
            continue;
        }
        let id = raw.to_string().unwrap_or_default();
        CoTaskMemFree(Some(raw.0 as *const std::ffi::c_void));
        if id.is_empty() {
            continue;
        }

        let (width, height) = match desktop.GetMonitorRECT(&windows::core::HSTRING::from(&id)) {
            Ok(rect) => {
                let w = (rect.right - rect.left).abs();
                let h = (rect.bottom - rect.top).abs();
                (w, h)
            }
            Err(_) => (0, 0),
        };

        out.push(DesktopMonitor {
            id,
            index,
            width,
            height,
            is_portrait: is_portrait_size(width, height),
        });
    }
    Ok(out)
}

#[cfg(windows)]
unsafe fn apply_wallpaper(
    desktop: &windows::Win32::UI::Shell::IDesktopWallpaper,
    monitor_id: Option<&str>,
    os_path: &str,
) -> AppResult<()> {
    use windows::core::{HSTRING, PCWSTR};
    use windows::Win32::UI::Shell::DWPOS_FILL;

    // Span mode cannot host different images per display.
    let _ = desktop.SetPosition(DWPOS_FILL);
    let _ = desktop.Enable(true);

    let wallpaper = HSTRING::from(os_path);
    let result = if let Some(id) = monitor_id {
        let mid = HSTRING::from(id);
        desktop.SetWallpaper(&mid, &wallpaper)
    } else {
        desktop.SetWallpaper(PCWSTR::null(), &wallpaper)
    };
    result.map_err(|e| AppError::Internal(format!("IDesktopWallpaper::SetWallpaper failed: {e}")))
}

/// Fill missing bounds from Tauri's monitor list (index-aligned fallback).
/// COM `GetMonitorRECT` is preferred; this only patches 0x0 entries.
pub fn fill_bounds_from_tauri(app: &tauri::AppHandle, monitors: &mut [DesktopMonitor]) {
    let Ok(tauri_mons) = app.available_monitors() else {
        return;
    };
    for (i, mon) in monitors.iter_mut().enumerate() {
        if mon.width > 0 && mon.height > 0 {
            continue;
        }
        let Some(tm) = tauri_mons.get(i) else {
            continue;
        };
        let size = tm.size();
        mon.width = size.width as i32;
        mon.height = size.height as i32;
        mon.is_portrait = is_portrait_size(mon.width, mon.height);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn portrait_is_taller_than_wide() {
        assert!(is_portrait_size(1080, 1920));
        assert!(!is_portrait_size(1920, 1080));
        assert!(!is_portrait_size(1080, 1080));
        assert!(is_portrait_size(-1080, -1920));
    }

    #[test]
    fn nested_init_com_does_not_panic() {
        let outer = init_com().unwrap();
        let inner = init_com().unwrap();
        assert!(!inner.should_uninit);
        drop(inner);
        drop(outer);
    }
}
