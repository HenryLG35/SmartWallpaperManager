use super::*;

/// Category-specific metadata for a tag.
/// Serializes with an internal `"type"` discriminant field.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum TagCategory {
    /// Standard descriptive tag (genre, mood or style).
    Descriptory,
    /// A real-world creator or digital artist.
    Artist {
        origin_platform: Option<String>,
        profile_url: Option<String>,
    },
    /// A fictional character from an IP.
    FictionalCharacter {
        franchise: Option<String>,
        company: Option<String>,
    },
}

/// Source medium for a tag assignment.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum SubDistributionType {
    None,
    Manga,
    Anime,
    Screencap,
    VideoGame,
    LightNovel,
}

/// A single entry in the relational tag taxonomy.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TagDefinition {
    pub id: String,
    pub name: String,
    pub category: TagCategory,
    pub custom_description: Option<String>,
    /// Absolute file path or remote URL for the tag's representative thumbnail.
    pub thumbnail_path: Option<String>,
    /// Safe Mode hides matching items. Rotation always excludes them.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub is_sensitive: Option<bool>,
}

/// AI / diffusion generation parameters for `is_ai_generated` assignments.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GenerationMetadata {
    pub positive_prompt: String,
    pub negative_prompt: String,
    pub base_model: String,
    pub seed: u64,
    /// LoRA / adapter names applied during generation.
    #[serde(default)]
    pub loras: Vec<String>,
}

/// Join-table row linking one wallpaper to one tag with contextual metadata.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WallpaperTagAssignment {
    pub wallpaper_id: String,
    pub tag_id: String,
    /// User-provided generation metadata.
    pub is_ai_generated: bool,
    /// True for licensed / official media; false for fanart.
    pub is_official_media: bool,
    pub sub_distribution_type: SubDistributionType,
    /// Chapter ID within the tagged collection (e.g. `"ch_42"`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source_chapter: Option<String>,
    /// Explicit 1-based page order within `source_chapter`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub page_number: Option<u32>,
    /// Diffusion / AI prompt payload when `is_ai_generated` is true.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub generation_metadata: Option<GenerationMetadata>,
}

/// Typed canonical SQLite snapshot for native AI consumers.
/// Holds every wallpaper record alongside the tag taxonomy and assignment join table,
/// so the entire library state can be loaded and saved atomically.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WallpaperIndex {
    /// Schema version for the serialized snapshot.
    pub version: u32,
    /// All wallpapers known to the vault.
    pub wallpapers: Vec<LocalWallpaper>,
    /// All tag definitions in the taxonomy.
    pub tags: Vec<TagDefinition>,
    /// Join table linking wallpapers to tags with contextual metadata.
    pub tag_assignments: Vec<WallpaperTagAssignment>,
}
