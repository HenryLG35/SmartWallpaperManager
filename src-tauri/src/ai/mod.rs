pub mod inference;
pub mod tag_identity;
pub mod tagger;

use serde::{Deserialize, Serialize};
use std::path::PathBuf;

/// WD14 ONNX tagger weights.
pub const WD14_MODEL_FILE: &str = "model.onnx";

/// WD14 label vocabulary (`tag_id,name,category,count`). Category `9` rows are
/// the rating heads (general / sensitive / questionable / explicit); category
/// `0` rows are general descriptive tags; category `4` rows are characters.
pub const WD14_TAGS_FILE: &str = "selected_tags.csv";

/// Required files in the local model directory.
const EXPECTED_ASSETS: &[&str] = &[WD14_MODEL_FILE, WD14_TAGS_FILE];

/// Presence and size of one expected asset.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelAsset {
    /// Bare filename, e.g. `model.onnx`.
    pub name: String,
    /// Absolute path this asset resolved to (whether or not it exists).
    pub path: String,
    pub present: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub size_bytes: Option<u64>,
}

/// Which inference assets are on disk, and where the app looked.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelStatus {
    /// Absolute path of the resolved `ai_models` directory.
    pub models_dir: String,
    /// True when `models_dir` itself exists.
    pub models_dir_exists: bool,
    pub assets: Vec<ModelAsset>,
    /// True only when every expected asset is present.
    pub ready: bool,
}

/// Only the preview's own application data is eligible for model discovery.
pub fn models_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    use tauri::Manager;
    app.path()
        .app_data_dir()
        .map(|dir| dir.join("ai_models"))
        .map_err(|e| e.to_string())
}

/// Report which expected assets are present. Used to gate ONNX session setup
/// and to tell the user exactly which weights are still missing.
pub fn model_status(app: &tauri::AppHandle) -> Result<ModelStatus, String> {
    let dir = models_dir(app)?;

    let assets: Vec<ModelAsset> = EXPECTED_ASSETS
        .iter()
        .map(|name| {
            let path = dir.join(name);
            let meta = std::fs::metadata(&path).ok();
            ModelAsset {
                name: (*name).to_string(),
                path: path.to_string_lossy().into_owned(),
                present: meta.as_ref().map(|m| m.is_file()).unwrap_or(false),
                size_bytes: meta.as_ref().filter(|m| m.is_file()).map(|m| m.len()),
            }
        })
        .collect();

    Ok(ModelStatus {
        models_dir: dir.to_string_lossy().into_owned(),
        models_dir_exists: dir.is_dir(),
        ready: assets.iter().all(|a| a.present),
        assets,
    })
}
