use serde::{Deserialize, Serialize};
use sysinfo::{Disks, System};

/// System statistics returned to the frontend dashboard.
/// Field names use camelCase in JSON (via serde rename_all).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemStats {
    /// Total capacity of the disk that contains the user home directory, in GB.
    pub total_disk_gb: f64,
    /// Used space on that disk, in GB.
    pub used_disk_gb: f64,
    /// Used disk space as a percentage (0-100).
    pub disk_usage_percent: f64,
    /// Total physical RAM, in GB.
    pub total_ram_gb: f64,
    /// Currently used RAM, in GB.
    pub used_ram_gb: f64,
    /// RAM usage as a percentage (0-100).
    pub ram_usage_percent: f64,
}

/// Collect live system statistics using the `sysinfo` crate.
pub fn collect() -> crate::error::AppResult<SystemStats> {
    let mut sys = System::new();
    sys.refresh_memory();

    let total_ram = sys.total_memory();
    let used_ram = sys.used_memory();

    let total_ram_gb = bytes_to_gb(total_ram);
    let used_ram_gb = bytes_to_gb(used_ram);
    let ram_usage_percent = pct(used_ram, total_ram);

    let home = std::env::var("USERPROFILE")
        .or_else(|_| std::env::var("HOME"))
        .map_err(|e| crate::error::AppError::Internal(e.to_string()))?;
    let home_path = std::path::PathBuf::from(&home);

    let disks = Disks::new_with_refreshed_list();

    // Prefer the disk whose mount point is the longest matching prefix of
    // the home directory (most-specific mount), then fall back to the disk
    // with the most total space so there is always a result.
    let disk = disks
        .iter()
        .filter(|d| home_path.starts_with(d.mount_point()))
        .max_by_key(|d| d.mount_point().as_os_str().len())
        .or_else(|| disks.iter().max_by_key(|d| d.total_space()))
        .ok_or_else(|| crate::error::AppError::Internal("No disks detected by sysinfo".into()))?;

    let total_disk = disk.total_space();
    let used_disk = total_disk.saturating_sub(disk.available_space());

    let total_disk_gb = bytes_to_gb(total_disk);
    let used_disk_gb = bytes_to_gb(used_disk);
    let disk_usage_percent = pct(used_disk, total_disk);

    Ok(SystemStats {
        total_disk_gb,
        used_disk_gb,
        disk_usage_percent,
        total_ram_gb,
        used_ram_gb,
        ram_usage_percent,
    })
}

#[inline]
fn bytes_to_gb(bytes: u64) -> f64 {
    (bytes as f64) / 1_073_741_824.0 // 1024^3
}

#[inline]
fn pct(used: u64, total: u64) -> f64 {
    if total == 0 {
        return 0.0;
    }
    (used as f64 / total as f64) * 100.0
}
