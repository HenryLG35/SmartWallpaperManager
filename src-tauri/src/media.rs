//! Local file hashing, AES-256-GCM vault storage, thumbnail generation, and
//! the `vault-img` URI-scheme handler that decrypts vault files for the WebView.

use aes_gcm::aead::{Aead, KeyInit};
use aes_gcm::{Aes256Gcm, Nonce};
use image::GenericImageView;
use rand::rngs::OsRng;
use rand::RngCore;
use sha2::{Digest, Sha256};
use std::fs::File;
use std::io::{self, BufReader, Read};
use std::path::{Path, PathBuf};
use tauri::http::{header::CONTENT_TYPE, Method, StatusCode};
use tauri::Manager;

/// Limit the longer edge of gallery thumbnails while preserving aspect ratio.
const THUMBNAIL_MAX_EDGE: u32 = 400;

/// Vault layout: magic | 12-byte nonce | ciphertext | 16-byte GCM tag.
const VAULT_MAGIC: &[u8] = b"SWMV1\0";
const VAULT_NONCE_LEN: usize = 12;
const VAULT_KEY_LEN: usize = 32;
/// AES-GCM authentication tag is 16 bytes; anything shorter cannot be valid.
const VAULT_TAG_LEN: usize = 16;

/// WebView2 maps this scheme to http://vault-img.localhost/.
pub const VAULT_IMG_SCHEME: &str = "vault-img";

/// Compositor scratch file for the all-displays command.
pub const ACTIVE_WALLPAPER_TEMP_NAME: &str = "swm_preview_active.jpg";

/// Per-monitor compositor scratch: `{app_local_data_dir}/desktop\swm_preview_active_{index}.jpg`.
pub fn active_wallpaper_temp_name(monitor_index: Option<usize>) -> String {
    match monitor_index {
        Some(i) => format!("swm_preview_active_{i}.jpg"),
        None => ACTIVE_WALLPAPER_TEMP_NAME.to_string(),
    }
}

/// Portrait = strictly taller than wide. Squares count as landscape.
pub fn is_portrait_px(width: u32, height: u32) -> bool {
    height > width
}

/// Hash the plaintext so identical files share an ID across paths and imports.
pub fn hash_file(path: &Path) -> io::Result<String> {
    let file = File::open(path)?;
    let mut reader = BufReader::new(file);
    let mut hasher = Sha256::new();
    let mut buf = [0u8; 8192];

    loop {
        let read = reader.read(&mut buf)?;
        if read == 0 {
            break;
        }
        hasher.update(&buf[..read]);
    }

    Ok(format!("{:x}", hasher.finalize()))
}

/// Image extensions the ingest / tagger pipelines accept (lowercase, no dot).
pub const IMAGE_EXTS: &[&str] = &["jpg", "jpeg", "png", "webp"];
/// Short-clip containers tagged via FFmpeg keyframes (lowercase, no dot).
pub const VIDEO_EXTS: &[&str] = &["mp4", "webm", "mov"];
/// Default number of evenly-spaced keyframes (20% / 50% / 80% of duration).
pub const DEFAULT_KEYFRAME_COUNT: usize = 3;

fn file_ext_lower(path: &Path) -> String {
    path.extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_ascii_lowercase())
        .unwrap_or_default()
}

pub fn is_video_path(path: &Path) -> bool {
    VIDEO_EXTS.contains(&file_ext_lower(path).as_str())
}

pub fn is_image_path(path: &Path) -> bool {
    IMAGE_EXTS.contains(&file_ext_lower(path).as_str())
}

pub fn is_supported_media(path: &Path) -> bool {
    is_image_path(path) || is_video_path(path)
}

/// Cache a PNG from the plaintext source before vault encryption. Small
/// images keep their original size. For videos, use the frame at 25%.
pub fn generate_thumbnail(path: &Path, output_path: &Path) -> Result<(), String> {
    if let Some(parent) = output_path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }

    if is_video_path(path) {
        return generate_video_thumbnail(path, output_path);
    }

    save_image_thumbnail(path, output_path)
}

fn save_image_thumbnail(path: &Path, output_path: &Path) -> Result<(), String> {
    let img = image::open(path).map_err(|e| e.to_string())?;
    let (width, height) = img.dimensions();

    let thumbnail = if width.max(height) > THUMBNAIL_MAX_EDGE {
        img.resize(
            THUMBNAIL_MAX_EDGE,
            THUMBNAIL_MAX_EDGE,
            image::imageops::FilterType::Lanczos3,
        )
    } else {
        img
    };

    thumbnail.save(output_path).map_err(|e| e.to_string())
}

mod video;
use video::generate_video_thumbnail;
pub use video::{extract_video_keyframes, probe_media_dimensions};
#[cfg(test)]
use video::{keyframe_fractions, parse_ffmpeg_duration, parse_ffmpeg_frame_size};

pub fn thumbnails_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_data_dir()
        .map(|p| p.join(".thumbnails"))
        .map_err(|e| e.to_string())
}

pub fn thumbnail_path_for_hash(app: &tauri::AppHandle, hash: &str) -> Result<PathBuf, String> {
    Ok(thumbnails_dir(app)?.join(format!("{hash}.png")))
}

/// Fill `wallpaper.thumbnail_path` when the plaintext PNG is on disk.
pub fn attach_thumbnail_path(app: &tauri::AppHandle, wallpaper: &mut crate::db::Wallpaper) {
    if let Ok(path) = thumbnail_path_for_hash(app, &wallpaper.hash) {
        if path.is_file() {
            wallpaper.thumbnail_path = Some(path.to_string_lossy().into_owned());
        }
    }
}

mod vault;
pub use vault::{copy_to_vault, materialize_active_wallpaper, read_plaintext, vault_dir};
#[cfg(test)]
use vault::{decrypt_bytes, encrypt_bytes};

mod protocol;
pub use protocol::handle_vault_img;
use protocol::is_inside;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn encrypted_import_rejects_header_loss_tampering_and_wrong_key() {
        let key = [1; 32];
        let original = b"test image bytes";
        let mut sealed = encrypt_bytes(original, &key).unwrap();
        assert_eq!(decrypt_bytes(&sealed, &key).unwrap(), original);
        assert!(decrypt_bytes(original, &key).is_err());
        assert!(decrypt_bytes(&sealed, &[2; 32]).is_err());
        *sealed.last_mut().unwrap() ^= 1;
        assert!(decrypt_bytes(&sealed, &key).is_err());
    }

    #[test]
    fn parse_ffmpeg_duration_hms() {
        let stderr = "Input #0, mov, from 'clip.mp4':\n  Duration: 00:01:02.50, start: 0.000000, bitrate: 1200 kb/s\n";
        let secs = parse_ffmpeg_duration(stderr).unwrap();
        assert!((secs - 62.5).abs() < 1e-6);
    }

    #[test]
    fn parse_ffmpeg_duration_rejects_na() {
        assert!(parse_ffmpeg_duration("Duration: N/A, start: 0.000000").is_none());
    }

    #[test]
    fn keyframe_fractions_default_three() {
        let f = keyframe_fractions(3);
        assert_eq!(f.len(), 3);
        assert!((f[0] - 0.2).abs() < 1e-9);
        assert!((f[1] - 0.5).abs() < 1e-9);
        assert!((f[2] - 0.8).abs() < 1e-9);
    }

    #[test]
    fn video_ext_detection() {
        assert!(is_video_path(Path::new("a.MP4")));
        assert!(is_video_path(Path::new("b.webm")));
        assert!(is_video_path(Path::new("c.mov")));
        assert!(!is_video_path(Path::new("d.jpg")));
        assert!(is_supported_media(Path::new("e.png")));
    }

    #[test]
    fn parse_ffmpeg_frame_size_from_stream_line() {
        let stderr = concat!(
            "Input #0, mov, from 'clip.mp4':\n",
            "  Duration: 00:00:05.00, start: 0.000000, bitrate: 800 kb/s\n",
            "    Stream #0:0(und): Video: h264 (High), yuv420p, 1920x1080, 30 fps\n",
        );
        assert_eq!(parse_ffmpeg_frame_size(stderr), Some((1920, 1080)));
    }

    #[test]
    fn parse_ffmpeg_frame_size_portrait() {
        let stderr =
            "    Stream #0:0: Video: hevc, yuv420p, 1080x1920 [SAR 1:1 DAR 9:16], 24 fps\n";
        assert_eq!(parse_ffmpeg_frame_size(stderr), Some((1080, 1920)));
    }

    #[test]
    fn active_temp_names_are_per_monitor() {
        assert_eq!(active_wallpaper_temp_name(None), "swm_preview_active.jpg");
        assert_eq!(
            active_wallpaper_temp_name(Some(0)),
            "swm_preview_active_0.jpg"
        );
        assert_eq!(
            active_wallpaper_temp_name(Some(2)),
            "swm_preview_active_2.jpg"
        );
    }

    #[test]
    fn portrait_px_is_taller() {
        assert!(is_portrait_px(1080, 1920));
        assert!(!is_portrait_px(1920, 1080));
        assert!(!is_portrait_px(1000, 1000));
    }
}
