use serde::{Deserialize, Serialize};

/// Wallpaper metadata for the TypeScript `Wallpaper` interface.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalWallpaper {
    pub id: String,
    pub title: String,
    pub resolution: String,
    pub file_size: String,
    pub aspect_ratio: String,
    pub date_added: Option<String>,
    pub is_favorite: bool,
    pub tags: Vec<String>,
    pub main_image_url: String,
    pub variants: Vec<LocalWallpaperVariant>,
    /// Preserve the optional 1-5 rating across bulk edits and Inbox reviews.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rating: Option<u8>,
    /// An item can still need Inbox review after tag assignment.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub needs_review: Option<bool>,
}

/// Thumbnail and display metadata for one version.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalWallpaperVariant {
    pub id: String,
    pub label: String,
    pub thumbnail_url: String,
    pub resolution: String,
    pub file_size: String,
}

#[cfg(test)]
pub use contracts::*;
#[cfg(test)]
mod contracts;
