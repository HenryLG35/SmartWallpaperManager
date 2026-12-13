mod storage;

use crate::library::err;
use std::path::Path;
use tauri::Manager;

#[derive(serde::Serialize, Default)]
pub struct ImportReport {
    processed: usize,
    failed: usize,
    skipped: usize,
    error: Option<String>,
}

impl ImportReport {
    fn record(&mut self, result: Result<crate::db::Wallpaper, String>) {
        match result {
            Ok(_) => self.processed += 1,
            Err(e) => {
                self.failed += 1;
                self.error = Some(e);
            }
        }
    }
}

pub fn import(
    app: tauri::AppHandle,
    paths: Vec<String>,
    demo: bool,
) -> Result<ImportReport, String> {
    let mut report = ImportReport::default();
    if demo {
        let dir = app.path().app_cache_dir().map_err(err)?.join("samples");
        for (name, data) in SAMPLES {
            let mut files = crate::temporary::TempFiles::default();
            let path = files.reserve(&dir, "preview", "jpg").map_err(err)?;
            std::fs::write(path, data).map_err(err)?;
            report.record(ingest_local_file(
                app.clone(),
                path.to_string_lossy().into_owned(),
                Some(name),
            ));
        }
    } else {
        let policy = storage::ImportPolicy::for_app(&app)?;
        for path in paths {
            report.skipped += policy
                .visit(Path::new(&path), &mut |path| {
                    report.record(ingest_local_file(
                        app.clone(),
                        path.to_string_lossy().into_owned(),
                        None,
                    ));
                })
                .map_err(err)?;
        }
    }
    Ok(report)
}

const SAMPLES: &[(&str, &[u8])] = &[
    ("Amber Pass", include_bytes!("../../demo/Amber Pass.jpg")),
    (
        "Coral Archipelago",
        include_bytes!("../../demo/Coral Archipelago.jpg"),
    ),
    (
        "Glacial Lake",
        include_bytes!("../../demo/Glacial Lake.jpg"),
    ),
    ("Jade Valley", include_bytes!("../../demo/Jade Valley.jpg")),
    (
        "Lavender Peak",
        include_bytes!("../../demo/Lavender Peak.jpg"),
    ),
    (
        "Moonlit Sound",
        include_bytes!("../../demo/Moonlit Sound.jpg"),
    ),
];

/// Import one image or video. The content hash serves as both ID and duplicate
/// key across source paths. Return an existing active record without copying
/// the file again. Removed records still reserve their hashes.
///
/// Generate the thumbnail from plaintext so a decode failure stops the import
/// before any vault or database write. The gallery reads unencrypted thumbnails
/// for speed. SQLite records the path to the AES-256-GCM vault copy
/// (`{hash}.{ext}`), so moving the source file does not break the library.
fn ingest_local_file(
    app: tauri::AppHandle,
    file_path: String,
    demo_title: Option<&str>,
) -> Result<crate::db::Wallpaper, String> {
    let source = std::path::Path::new(&file_path);
    if !source.is_file() {
        return Err(format!("File not found: {file_path}"));
    }
    if !crate::media::is_supported_media(source) {
        return Err(format!(
            "Unsupported media type (need jpg/png/webp or mp4/webm/mov): {file_path}"
        ));
    }

    let hash = crate::media::hash_file(source).map_err(|e| e.to_string())?;

    // Serialize canonical registration against review mutations.
    let state = app.state::<crate::AppState>();
    let _guard = state.policy.lock().map_err(|e| e.to_string())?;

    let conn = crate::db::open_connection(&app).map_err(|e| e.to_string())?;

    if let Some(mut existing) =
        crate::db::find_wallpaper_by_hash(&conn, &hash).map_err(|e| e.to_string())?
    {
        if crate::db::find_wallpaper_by_id(&conn, &existing.id)
            .map_err(|e| e.to_string())?
            .is_none()
        {
            return Err(
                "This item was removed. Stored media is retained. Restore and reimport are unavailable.".into(),
            );
        }
        crate::media::attach_thumbnail_path(&app, &mut existing);
        return Ok(existing);
    }

    let original_filename = demo_title
        .unwrap_or_else(|| {
            source
                .file_name()
                .and_then(|s| s.to_str())
                .unwrap_or("unknown")
        })
        .to_string();

    let thumb_path = crate::media::thumbnails_dir(&app)?.join(format!("{hash}.png"));
    crate::media::generate_thumbnail(source, &thumb_path)?;

    let vault_dir = crate::media::vault_dir(&app)?;
    let vault_path = crate::media::copy_to_vault(&app, source, &vault_dir, &hash)?;

    // Rotation uses the dimensions to match the display orientation.
    let (width, height, is_portrait) = match crate::media::probe_media_dimensions(source) {
        Ok((w, h)) => (Some(w), Some(h), crate::media::is_portrait_px(w, h)),
        Err(e) => {
            eprintln!("ingest: dimension probe failed for {file_path}: {e}");
            (None, None, false)
        }
    };

    let mut wallpaper = crate::db::Wallpaper {
        id: hash.clone(),
        path: vault_path.to_string_lossy().into_owned(),
        filename: original_filename,
        hash,
        rating: None,
        is_ai_generated: false,
        rotation_eligible: false,
        width,
        height,
        is_portrait,
        thumbnail_path: None,
    };

    let tx = conn.unchecked_transaction().map_err(err)?;
    crate::db::insert_wallpaper(&tx, &wallpaper).map_err(err)?;
    let metadata = serde_json::json!({
        "dateAdded":chrono::Local::now().to_rfc3339(),
        "fileSize":format!("{:.1} KB",source.metadata().map_err(err)?.len() as f64 / 1024.0),
        "aspectRatio":width.zip(height).map(|(w,h)|format!("{:.2}",w as f64/h.max(1) as f64)),
    });
    tx.execute(
        "UPDATE wallpapers SET metadata=?1 WHERE id=?2",
        (metadata.to_string(), &wallpaper.id),
    )
    .map_err(err)?;

    if demo_title.is_some() {
        for tag in [
            "Landscapes",
            if is_portrait { "Portrait" } else { "Landscape" },
        ] {
            crate::library::migration::assign_name(&tx, &wallpaper.id, tag)?;
        }
        tx.execute(
            "UPDATE tag_assignments SET metadata=?1 \
             WHERE wallpaper_id=?2 \
             AND tag_id IN (SELECT id FROM tags WHERE name='Landscapes')",
            (
                serde_json::json!({"sourceChapter": "Horizon"}).to_string(),
                &wallpaper.id,
            ),
        )
        .map_err(err)?;
    }

    tx.commit().map_err(err)?;
    crate::media::attach_thumbnail_path(&app, &mut wallpaper);

    Ok(wallpaper)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bundled_samples_decode_with_distinct_content_and_both_orientations() {
        let mut hashes = std::collections::HashSet::new();
        let mut portrait = false;
        for (_, bytes) in SAMPLES {
            use sha2::Digest;
            assert!(hashes.insert(sha2::Sha256::digest(bytes)));
            let image = image::load_from_memory(bytes).unwrap();
            portrait |= image.height() > image.width();
        }
        assert!(portrait && hashes.len() == 6);
    }
}
