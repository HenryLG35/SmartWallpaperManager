use super::*;
pub(super) fn generate_video_thumbnail(path: &Path, output_path: &Path) -> Result<(), String> {
    let mut frames = crate::temporary::TempFiles::default();
    let tmp = frames
        .reserve(&std::env::temp_dir(), "swm_thumbnail", "jpg")
        .map_err(|e| e.to_string())?;
    let duration = probe_video_duration_secs(path).map_err(|e| e.to_string())?;
    let at = (duration * 0.25).max(0.0);
    extract_frame_at(path, at, tmp).map_err(|e| e.to_string())?;
    save_image_thumbnail(tmp, output_path)
}

pub fn temp_keyframes_dir(app: &tauri::AppHandle) -> Result<PathBuf, crate::error::AppError> {
    app.path()
        .app_data_dir()
        .map(|p| p.join(".temp_keyframes"))
        .map_err(|e| crate::error::AppError::Internal(e.to_string()))
}

/// Probe duration with `ffmpeg -i`, then extract `count` JPEGs at even
/// interior timestamps (by default 20%, 50% and 80%). Writes
/// `{app_data_dir}/.temp_keyframes/{hash}_{index}.jpg`.
pub fn extract_video_keyframes(
    app: &tauri::AppHandle,
    video_path: &Path,
    count: usize,
) -> Result<crate::temporary::TempFiles, crate::error::AppError> {
    use crate::error::AppError;

    if !video_path.is_file() {
        return Err(AppError::NotFound(format!(
            "Video not found: {}",
            video_path.display()
        )));
    }
    let count = if count == 0 {
        DEFAULT_KEYFRAME_COUNT
    } else {
        count
    };
    let duration = probe_video_duration_secs(video_path)?;
    if duration <= 0.0 {
        return Err(AppError::Internal(format!(
            "ffmpeg reported non-positive duration for {}",
            video_path.display()
        )));
    }

    let dir = temp_keyframes_dir(app)?;
    std::fs::create_dir_all(&dir)?;

    extract_keyframes_in(&dir, duration, count, |at, dest| {
        extract_frame_at(video_path, at, dest)
    })
}

fn extract_keyframes_in(
    dir: &Path,
    duration: f64,
    count: usize,
    mut extract: impl FnMut(f64, &Path) -> Result<(), crate::error::AppError>,
) -> Result<crate::temporary::TempFiles, crate::error::AppError> {
    let mut frames = crate::temporary::TempFiles::default();
    for frac in keyframe_fractions(count) {
        let dest = frames.reserve(dir, "swm_frame", "jpg")?;
        extract(duration * frac, dest)?;
    }
    Ok(frames)
}

/// Interior samples in `(0, 1)`. Three frames land on 0.20 / 0.50 / 0.80.
pub fn keyframe_fractions(count: usize) -> Vec<f64> {
    if count == 0 {
        return Vec::new();
    }
    if count == 1 {
        return vec![0.5];
    }
    (0..count)
        .map(|i| 0.2 + 0.6 * (i as f64) / (count - 1) as f64)
        .collect()
}

fn ffmpeg_command() -> std::process::Command {
    let mut cmd = std::process::Command::new("ffmpeg");
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd
}

fn probe_video_duration_secs(path: &Path) -> Result<f64, crate::error::AppError> {
    use crate::error::AppError;

    let output = ffmpeg_command()
        .args(["-hide_banner", "-i"])
        .arg(path)
        .output()
        .map_err(|e| {
            AppError::Internal(format!(
                "ffmpeg not found on PATH ({e}). Install FFmpeg to ingest and tag video."
            ))
        })?;
    let stderr = String::from_utf8_lossy(&output.stderr);
    parse_ffmpeg_duration(&stderr).ok_or_else(|| {
        AppError::Internal(format!(
            "Could not parse video duration from ffmpeg for {}:\n{stderr}",
            path.display()
        ))
    })
}

/// Parse `Duration: HH:MM:SS.xx` from `ffmpeg -i` stderr.
pub fn parse_ffmpeg_duration(stderr: &str) -> Option<f64> {
    let idx = stderr.find("Duration:")?;
    let rest = stderr[idx + "Duration:".len()..].trim_start();
    let token = rest.split(',').next()?.trim();
    if token.is_empty() || token.eq_ignore_ascii_case("N/A") {
        return None;
    }
    let parts: Vec<&str> = token.split(':').collect();
    if parts.len() == 3 {
        let hours: f64 = parts[0].parse().ok()?;
        let minutes: f64 = parts[1].parse().ok()?;
        let seconds: f64 = parts[2].parse().ok()?;
        Some(hours * 3600.0 + minutes * 60.0 + seconds)
    } else {
        token.parse().ok()
    }
}

/// `1920x1080` (or similar) from `ffmpeg -i` stderr `Stream #... Video:` lines.
pub fn parse_ffmpeg_frame_size(stderr: &str) -> Option<(u32, u32)> {
    for line in stderr.lines() {
        if !line.to_ascii_lowercase().contains("video:") {
            continue;
        }
        let bytes = line.as_bytes();
        let mut i = 0;
        while i < bytes.len() {
            if !bytes[i].is_ascii_digit() {
                i += 1;
                continue;
            }
            let start = i;
            while i < bytes.len() && bytes[i].is_ascii_digit() {
                i += 1;
            }
            if i >= bytes.len() || bytes[i] != b'x' {
                continue;
            }
            let w_tok = &line[start..i];
            i += 1;
            let h_start = i;
            while i < bytes.len() && bytes[i].is_ascii_digit() {
                i += 1;
            }
            if i == h_start {
                continue;
            }
            let h_tok = &line[h_start..i];
            if let (Ok(w), Ok(h)) = (w_tok.parse::<u32>(), h_tok.parse::<u32>()) {
                if w >= 16 && h >= 16 {
                    return Some((w, h));
                }
            }
        }
    }
    None
}

fn probe_video_dimensions(path: &Path) -> Result<(u32, u32), String> {
    let output = ffmpeg_command()
        .args(["-hide_banner", "-i"])
        .arg(path)
        .output()
        .map_err(|e| format!("ffmpeg not found on PATH ({e}). Install FFmpeg to ingest video."))?;
    let stderr = String::from_utf8_lossy(&output.stderr);
    parse_ffmpeg_frame_size(&stderr).ok_or_else(|| {
        format!(
            "Could not parse video frame size from ffmpeg for {}",
            path.display()
        )
    })
}

/// Pixel size of a still (`image` crate) or video (`ffmpeg -i` stream line).
/// Used at ingest to persist `width` / `height` / `is_portrait` for rotation.
pub fn probe_media_dimensions(path: &Path) -> Result<(u32, u32), String> {
    if is_video_path(path) {
        probe_video_dimensions(path)
    } else {
        image::image_dimensions(path).map_err(|e| e.to_string())
    }
}

fn extract_frame_at(
    video_path: &Path,
    seconds: f64,
    dest: &Path,
) -> Result<(), crate::error::AppError> {
    use crate::error::AppError;

    if let Some(parent) = dest.parent() {
        std::fs::create_dir_all(parent)?;
    }
    let ss = format!("{seconds:.3}");
    let output = ffmpeg_command()
        .args(["-y", "-ss", &ss, "-i"])
        .arg(video_path)
        .args(["-frames:v", "1", "-q:v", "2"])
        .arg(dest)
        .output()
        .map_err(|e| {
            AppError::Internal(format!(
                "ffmpeg not found on PATH ({e}). Install FFmpeg to ingest and tag video."
            ))
        })?;
    if !dest.is_file() {
        let err = String::from_utf8_lossy(&output.stderr);
        return Err(AppError::Internal(format!(
            "ffmpeg failed to extract a frame at {ss}s from {}:\n{err}",
            video_path.display()
        )));
    }
    Ok(())
}

#[cfg(test)]
mod frame_cleanup_tests {
    use super::*;
    #[test]
    fn actual_extraction_loop_cleans_partial_failure_and_success() {
        let mut outputs = Vec::new();
        let result = extract_keyframes_in(&std::env::temp_dir(), 10.0, 3, |_, path| {
            std::fs::write(path, b"partial frame")?;
            outputs.push(path.to_path_buf());
            if outputs.len() == 2 {
                return Err(crate::error::AppError::Internal("ffmpeg failure".into()));
            }
            Ok(())
        });
        assert!(result.is_err());
        assert_eq!(outputs.len(), 2);
        assert!(outputs.iter().all(|p| !p.exists()));
        let frames = extract_keyframes_in(&std::env::temp_dir(), 10.0, 3, |_, p| {
            std::fs::write(p, b"frame").map_err(Into::into)
        })
        .unwrap();
        let paths = frames.paths().to_vec();
        assert!(paths.iter().all(|p| p.exists()));
        drop(frames);
        assert!(paths.iter().all(|p| !p.exists()));
    }
}
