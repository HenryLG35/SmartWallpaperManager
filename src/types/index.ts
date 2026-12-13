export interface WallpaperVariant {
  id: string;
  label: string;
  thumbnailUrl: string;
  resolution: string;
  fileSize: string;
}

export interface Wallpaper {
  id: string;
  title: string;
  resolution: string;
  fileSize: string;
  aspectRatio: string;
  dateAdded: string | null;
  isFavorite: boolean;
  tags: string[];
  mainImageUrl: string;
  variants: WallpaperVariant[];
  /** Optional user rating, from one to five. */
  rating?: number | null;
  /**
   * When true, surface in the Triage Inbox even if tag assignments already exist.
   * Imported media starts pending until an explicit Inbox approval.
   */
  needsReview?: boolean;
  rotationEligible?: boolean;
  width?: number | null;
  height?: number | null;
  isPortrait?: boolean | null;
}

/**
 * Live disk + RAM snapshot from `stats::collect()`. Mirrors the Rust
 * `SystemStats` struct field-for-field (camelCase via serde).
 *
 * Disk figures describe the volume that mounts the user home directory,
 * chosen by longest-prefix mount match.
 */
export interface SystemStats {
  totalDiskGb: number;
  usedDiskGb: number;
  /** Used disk space as a percentage (0-100). */
  diskUsagePercent: number;
  totalRamGb: number;
  usedRamGb: number;
  /** RAM usage as a percentage (0-100). */
  ramUsagePercent: number;
}

/** One expected inference asset in `./ai_models/` (mirrors Rust `ai::ModelAsset`). */
export interface ModelAsset {
  /** Bare filename, e.g. `model.onnx`. */
  name: string;
  /** Absolute path this asset resolved to, whether or not it exists. */
  path: string;
  present: boolean;
  sizeBytes?: number;
}

/**
 * Which local inference assets are on disk (mirrors Rust `ai::ModelStatus`).
 * `ready` is true only when every expected asset is present, so it gates
 * ONNX session creation.
 */
export interface ModelStatus {
  /** Absolute path of the resolved `ai_models` directory. */
  modelsDir: string;
  modelsDirExists: boolean;
  assets: ModelAsset[];
  ready: boolean;
}

/** WD14 ratings in order of increasing sensitivity. */
export type ContentRating =
  "general" | "sensitive" | "questionable" | "explicit";

/** One predicted label with its probability (mirrors Rust `ScoredTag`). */
export interface ScoredTag {
  name: string;
  /** Probability from 0 to 1. */
  confidence: number;
}

/** Results from a single WD14 inference pass. */
export interface Wd14Prediction {
  /** General descriptive tags at or above `threshold`, highest confidence first. */
  general: ScoredTag[];
  /** Character tags, held to a higher threshold than general tags. */
  characters: ScoredTag[];
  /** Winning rating head. */
  rating: ContentRating;
  /** All four rating scores, so the UI can show how close the call was. */
  ratingScores: ScoredTag[];
  /** True when `rating` is anything other than `general`. */
  isSensitive: boolean;
  /** Threshold actually applied to general tags, after clamping. */
  threshold: number;
  /**
   * Execution provider the session requested (e.g. `DirectML`). ONNX Runtime
   * may still have fallen back to CPU at registration time.
   */
  executionProvider: string;
  inferenceMs: number;
}

/**
 * Discriminated union matching Rust's `TagCategory` enum.
 * Serialized with an internal `"type"` field (`serde tag`).
 */
export type TagCategory =
  | { type: "descriptory" }
  | { type: "artist"; originPlatform: string | null; profileUrl: string | null }
  | {
      type: "fictionalCharacter";
      franchise: string | null;
      company: string | null;
    };

/** Source medium for a tag assignment. */
export type SubDistributionType =
  "none" | "manga" | "anime" | "screencap" | "videoGame" | "lightNovel";

/** A single entry in the relational tag taxonomy (`TagDefinition` in Rust). */
export interface TagDefinition {
  id: string;
  name: string;
  category: TagCategory;
  customDescription: string | null;
  /** Absolute file path or remote URL for the tag's representative thumbnail. */
  thumbnailPath: string | null;
  /** Safe Mode hides matching items. Rotation always excludes them. */
  isSensitive?: boolean | null;
}

/**
 * AI / diffusion generation parameters for wallpapers flagged `isAiGenerated`.
 * Attached optionally on a `WallpaperTagAssignment`.
 */
export interface GenerationMetadata {
  positivePrompt: string;
  negativePrompt: string;
  baseModel: string;
  seed: number;
  /** LoRA / adapter names applied during generation. */
  loras: string[];
}

/** Join-table row linking one wallpaper to one tag (`WallpaperTagAssignment` in Rust). */
export interface WallpaperTagAssignment {
  wallpaperId: string;
  tagId: string;
  /** User-supplied generation flag. */
  isAiGenerated: boolean | null;
  /** True for licensed / official media; false for fanart. */
  isOfficialMedia: boolean | null;
  subDistributionType: SubDistributionType | null;
  /** Pages with the same tag and chapter form a collection chapter. */
  sourceChapter?: string | null;
  /** Explicit 1-based page order within `sourceChapter`. Falls back to filename sort. */
  pageNumber?: number | null;
  /** Generation settings recorded when `isAiGenerated` is true. */
  generationMetadata?: GenerationMetadata | null;
}

/** A wallpaper and its position within a chapter. */
export interface CollectionPage {
  wallpaper: Wallpaper;
  pageNumber: number | null;
  sourceChapter: string;
}

/** One chapter with its display label and ordered pages. */
export interface CollectionChapter {
  chapterId: string;
  label: string;
  pageCount: number;
  pages: CollectionPage[];
}

/** Chapters grouped under a shared tag. */
export interface CollectionSeries {
  tagId: string;
  tagName: string;
  tag: TagDefinition;
  chapters: CollectionChapter[];
  totalPages: number;
  chapterCount: number;
  coverUrl: string | null;
}

/** SQLite library snapshot returned by the native process. */
export interface WallpaperIndex {
  version: number;
  /** All wallpapers tracked in the vault. */
  wallpapers: Wallpaper[];
  tags: TagDefinition[];
  tagAssignments: WallpaperTagAssignment[];
}
