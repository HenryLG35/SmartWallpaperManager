//! WD14 expects a 448x448 NHWC tensor with BGR values in 0..=255.
//! The model scales its input and applies sigmoid to its output.
//!
//! Each output probability corresponds to a row in selected_tags.csv.
//! Category 0 identifies general tags, 4 identifies characters and 9 identifies
//! ratings. The highest scoring rating determines sensitivity even when no
//! descriptive tags reach the threshold.

use std::collections::HashMap;
use std::path::Path;
use std::sync::{Arc, Mutex, OnceLock};

use ndarray::Array4;
use ort::session::{builder::GraphOptimizationLevel, Session};
use ort::value::TensorRef;
use serde::{Deserialize, Serialize};

use crate::error::{AppError, AppResult};

/// Square edge length the WD14 v2/v3 taggers expect.
const INPUT_SIZE: u32 = 448;

const CATEGORY_GENERAL: u32 = 0;
const CATEGORY_CHARACTER: u32 = 4;
const CATEGORY_RATING: u32 = 9;

/// Default confidence floor for general tags. Matches the threshold the
/// upstream WD14 demo ships with.
pub const DEFAULT_THRESHOLD: f32 = 0.35;

/// Require higher confidence for character matches.
pub const CHARACTER_THRESHOLD: f32 = 0.75;

/// WD14 ratings in order of increasing sensitivity.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ContentRating {
    General,
    Sensitive,
    Questionable,
    Explicit,
}

impl ContentRating {
    fn from_label(label: &str) -> Option<Self> {
        match label {
            "general" => Some(Self::General),
            "sensitive" => Some(Self::Sensitive),
            "questionable" => Some(Self::Questionable),
            "explicit" => Some(Self::Explicit),
            _ => None,
        }
    }

    /// Everything above `general` trips Safe Mode blur.
    pub fn is_sensitive(self) -> bool {
        !matches!(self, Self::General)
    }

    fn rank(self) -> u8 {
        match self {
            Self::General => 0,
            Self::Sensitive => 1,
            Self::Questionable => 2,
            Self::Explicit => 3,
        }
    }
}

/// One predicted label with its probability in `0..=1`.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScoredTag {
    pub name: String,
    pub confidence: f32,
}

/// Full result of one WD14 pass.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Wd14Prediction {
    /// General descriptive tags at or above `threshold`, highest first.
    pub general: Vec<ScoredTag>,
    /// Character tags at or above `CHARACTER_THRESHOLD`, highest first.
    pub characters: Vec<ScoredTag>,
    /// Winning rating head.
    pub rating: ContentRating,
    /// All four rating scores, so the UI can show how close the call was.
    pub rating_scores: Vec<ScoredTag>,
    /// True when `rating` is anything other than `general`.
    pub is_sensitive: bool,
    /// Threshold actually applied to general tags.
    pub threshold: f32,
    /// Requested provider. ONNX Runtime may fall back to the CPU.
    pub execution_provider: String,
    pub inference_ms: u64,
}

/// CSV rows follow model output order, independent of tag_id.
#[derive(Debug, Deserialize)]
struct TagRow {
    #[allow(dead_code)]
    tag_id: i64,
    name: String,
    category: u32,
    #[allow(dead_code)]
    count: i64,
}

struct Label {
    name: String,
    category: u32,
}

fn ort_err(context: &str, err: ort::Error) -> AppError {
    AppError::Internal(format!("ONNX {context}: {err}"))
}

/// Loaded model + vocabulary, ready to score images.
pub struct Wd14Tagger {
    /// Concurrent commands share a session that requires mutable access.
    session: Mutex<Session>,
    /// Indexed by model output position.
    labels: Vec<Label>,
    execution_provider: String,
}

impl Wd14Tagger {
    /// Build a session over `model_path` and parse `tags_path`.
    ///
    /// Both files are checked before the (much more expensive) session build so
    /// a missing vocabulary fails fast with a useful message.
    pub fn load(model_path: &Path, tags_path: &Path) -> AppResult<Self> {
        if !model_path.is_file() {
            return Err(AppError::NotFound(format!(
                "WD14 weights not found at {}",
                model_path.display()
            )));
        }
        if !tags_path.is_file() {
            return Err(AppError::NotFound(format!(
                "WD14 tag vocabulary not found at {}",
                tags_path.display()
            )));
        }

        let labels = load_labels(tags_path)?;

        let builder = Session::builder().map_err(|e| ort_err("session builder", e))?;
        let builder = builder
            .with_optimization_level(GraphOptimizationLevel::Level3)
            .map_err(|e| ort_err("optimization level", e.into()))?;

        // ONNX Runtime can use the CPU if DirectML is unavailable.
        #[cfg(windows)]
        let (builder, execution_provider) = (
            builder
                .with_execution_providers([ort::ep::DirectML::default().build()])
                .map_err(|e| ort_err("DirectML registration", e.into()))?,
            "DirectML".to_string(),
        );
        #[cfg(not(windows))]
        let (builder, execution_provider) = (builder, "CPU".to_string());

        let mut builder = builder;
        let session = builder
            .commit_from_file(model_path)
            .map_err(|e| ort_err("model load", e))?;

        Ok(Self {
            session: Mutex::new(session),
            labels,
            execution_provider,
        })
    }

    /// Score one image.
    ///
    /// `threshold` is clamped into `0.01..=0.99`: a caller-supplied `0.0` would
    /// return all ~9k tags and a `1.0` would return none, and neither is ever
    /// what the UI wants.
    pub fn predict(&self, image_path: &Path, threshold: f32) -> AppResult<Wd14Prediction> {
        let threshold = threshold.clamp(0.01, 0.99);
        let input = preprocess(image_path)?;

        let started = std::time::Instant::now();

        let scores = {
            let mut session = self
                .session
                .lock()
                .map_err(|_| AppError::Internal("ONNX session mutex poisoned".into()))?;

            let tensor =
                TensorRef::from_array_view(&input).map_err(|e| ort_err("input tensor", e))?;
            let outputs = session
                .run(ort::inputs![tensor])
                .map_err(|e| ort_err("inference", e))?;

            // Single-output graph (`predictions_sigmoid`); taken positionally so
            // a renamed output in a future model revision doesn't break this.
            let array = outputs[0]
                .try_extract_array::<f32>()
                .map_err(|e| ort_err("output extract", e))?;

            array.iter().copied().collect::<Vec<f32>>()
        };

        let inference_ms = started.elapsed().as_millis() as u64;

        if scores.len() != self.labels.len() {
            return Err(AppError::Internal(format!(
                "model/vocabulary mismatch: graph produced {} scores but selected_tags.csv \
                 defines {} labels — the .onnx and .csv in ai_models/ are from different \
                 WD14 releases",
                scores.len(),
                self.labels.len()
            )));
        }

        if scores
            .iter()
            .any(|s| !s.is_finite() || !(0.0..=1.0).contains(s))
        {
            return Err(AppError::Internal("Invalid tagger output".into()));
        }
        let mut general: Vec<ScoredTag> = Vec::new();
        let mut characters: Vec<ScoredTag> = Vec::new();
        let mut rating_scores: Vec<ScoredTag> = Vec::new();

        for (label, &confidence) in self.labels.iter().zip(scores.iter()) {
            let scored = || ScoredTag {
                name: label.name.clone(),
                confidence,
            };
            match label.category {
                CATEGORY_RATING => rating_scores.push(scored()),
                CATEGORY_GENERAL if confidence >= threshold => general.push(scored()),
                CATEGORY_CHARACTER if confidence >= CHARACTER_THRESHOLD => {
                    characters.push(scored())
                }
                _ => {}
            }
        }

        let sort_desc = |v: &mut Vec<ScoredTag>| {
            v.sort_by(|a, b| {
                b.confidence
                    .partial_cmp(&a.confidence)
                    .unwrap_or(std::cmp::Ordering::Equal)
            })
        };
        sort_desc(&mut general);
        sort_desc(&mut characters);
        sort_desc(&mut rating_scores);

        // The rating heads are a softmax-style group, so the winner is the
        // argmax rather than anything threshold-based.
        let rating = rating_scores
            .first()
            .and_then(|top| ContentRating::from_label(&top.name))
            .ok_or_else(|| {
                AppError::Internal(
                    "no category-9 rating rows found in selected_tags.csv — cannot determine \
                     content rating"
                        .into(),
                )
            })?;

        Ok(Wd14Prediction {
            general,
            characters,
            rating,
            rating_scores,
            is_sensitive: rating.is_sensitive(),
            threshold,
            execution_provider: self.execution_provider.clone(),
            inference_ms,
        })
    }
}

/// Parse `selected_tags.csv` in file order, preserving row index as output
/// index.
fn load_labels(tags_path: &Path) -> AppResult<Vec<Label>> {
    let mut reader = csv::Reader::from_path(tags_path)
        .map_err(|e| AppError::Internal(format!("open {}: {e}", tags_path.display())))?;

    let mut labels = Vec::new();
    for (row, record) in reader.deserialize::<TagRow>().enumerate() {
        let record = record.map_err(|e| {
            AppError::Internal(format!(
                "{}: malformed row {}: {e}",
                tags_path.display(),
                row + 2 // +1 for the header, +1 for 1-based line numbers
            ))
        })?;
        labels.push(Label {
            name: record.name,
            category: record.category,
        });
    }

    if labels.is_empty() {
        return Err(AppError::Internal(format!(
            "{} contained no tag rows",
            tags_path.display()
        )));
    }

    Ok(labels)
}

/// Pad on white, then resize and convert to unnormalized BGR.
fn preprocess(image_path: &Path) -> AppResult<Array4<f32>> {
    let decoded = image::open(image_path)
        .map_err(|e| AppError::Internal(format!("decode {}: {e}", image_path.display())))?;
    let rgba = decoded.to_rgba8();
    let (width, height) = rgba.dimensions();

    if width == 0 || height == 0 {
        return Err(AppError::Internal(format!(
            "{} decoded to a zero-sized image",
            image_path.display()
        )));
    }

    // Square padding preserves the aspect ratio during resizing.
    let side = width.max(height);
    let mut canvas = image::RgbImage::from_pixel(side, side, image::Rgb([255, 255, 255]));
    let offset_x = (side - width) / 2;
    let offset_y = (side - height) / 2;

    for (x, y, pixel) in rgba.enumerate_pixels() {
        let [r, g, b, a] = pixel.0;
        // Alpha-composite over white rather than ignoring alpha: a transparent
        // PNG would otherwise decode to black and read as real dark content.
        let alpha = f32::from(a) / 255.0;
        let over_white =
            |channel: u8| (f32::from(channel) * alpha + 255.0 * (1.0 - alpha)).round() as u8;
        canvas.put_pixel(
            offset_x + x,
            offset_y + y,
            image::Rgb([over_white(r), over_white(g), over_white(b)]),
        );
    }

    let resized = image::imageops::resize(
        &canvas,
        INPUT_SIZE,
        INPUT_SIZE,
        image::imageops::FilterType::Lanczos3,
    );

    let edge = INPUT_SIZE as usize;
    let mut tensor = Array4::<f32>::zeros((1, edge, edge, 3));
    for (x, y, pixel) in resized.enumerate_pixels() {
        let [r, g, b] = pixel.0;
        let (row, col) = (y as usize, x as usize);
        tensor[[0, row, col, 0]] = f32::from(b);
        tensor[[0, row, col, 1]] = f32::from(g);
        tensor[[0, row, col, 2]] = f32::from(r);
    }

    Ok(tensor)
}

/// Share one session across the process because model initialization is expensive.
/// A failed load leaves the slot empty so the next call can retry.
static TAGGER: OnceLock<Mutex<Option<Arc<Wd14Tagger>>>> = OnceLock::new();

/// Get the shared tagger, loading it on first use.
pub fn shared(app: &tauri::AppHandle) -> AppResult<Arc<Wd14Tagger>> {
    let slot = TAGGER.get_or_init(|| Mutex::new(None));
    let mut guard = slot
        .lock()
        .map_err(|_| AppError::Internal("tagger cache mutex poisoned".into()))?;

    if let Some(existing) = guard.as_ref() {
        return Ok(Arc::clone(existing));
    }

    let tagger = Arc::new(Wd14Tagger::load(
        &super::models_dir(app)
            .map_err(AppError::Internal)?
            .join(super::WD14_MODEL_FILE),
        &super::models_dir(app)
            .map_err(AppError::Internal)?
            .join(super::WD14_TAGS_FILE),
    )?);
    *guard = Some(Arc::clone(&tagger));
    Ok(tagger)
}

/// Merge per-frame WD14 results. Tag scores missing on a frame
/// count as 0 so a one-frame flash does not survive the aggregate floor.
pub fn aggregate_frame_predictions(frames: &[Wd14Prediction], threshold: f32) -> Wd14Prediction {
    let threshold = threshold.clamp(0.01, 0.99);
    let n = frames.len().max(1) as f32;

    let mut general_sum: HashMap<String, f32> = HashMap::new();
    let mut character_sum: HashMap<String, f32> = HashMap::new();
    let mut rating_sum: HashMap<String, f32> = HashMap::new();
    let mut inference_ms = 0u64;
    let mut execution_provider = String::from("CPU");
    let mut any_sensitive = false;

    for (i, frame) in frames.iter().enumerate() {
        inference_ms = inference_ms.saturating_add(frame.inference_ms);
        if i == 0 {
            execution_provider = frame.execution_provider.clone();
        }
        if frame.is_sensitive {
            any_sensitive = true;
        }
        for tag in &frame.general {
            *general_sum.entry(tag.name.clone()).or_insert(0.0) += tag.confidence;
        }
        for tag in &frame.characters {
            *character_sum.entry(tag.name.clone()).or_insert(0.0) += tag.confidence;
        }
        for tag in &frame.rating_scores {
            *rating_sum.entry(tag.name.clone()).or_insert(0.0) += tag.confidence;
        }
    }

    let mut general: Vec<ScoredTag> = general_sum
        .into_iter()
        .map(|(name, sum)| ScoredTag {
            name,
            confidence: sum / n,
        })
        .filter(|t| t.confidence >= threshold)
        .collect();
    let mut characters: Vec<ScoredTag> = character_sum
        .into_iter()
        .map(|(name, sum)| ScoredTag {
            name,
            confidence: sum / n,
        })
        .filter(|t| t.confidence >= CHARACTER_THRESHOLD)
        .collect();
    let mut rating_scores: Vec<ScoredTag> = rating_sum
        .into_iter()
        .map(|(name, sum)| ScoredTag {
            name,
            confidence: sum / n,
        })
        .collect();

    let sort_desc = |v: &mut Vec<ScoredTag>| {
        v.sort_by(|a, b| {
            b.confidence
                .partial_cmp(&a.confidence)
                .unwrap_or(std::cmp::Ordering::Equal)
        });
    };
    sort_desc(&mut general);
    sort_desc(&mut characters);
    sort_desc(&mut rating_scores);

    let rating = frames
        .iter()
        .map(|f| f.rating)
        .max_by_key(|r| r.rank())
        .unwrap_or(ContentRating::General);

    let is_sensitive = any_sensitive || rating.is_sensitive();

    Wd14Prediction {
        general,
        characters,
        rating,
        rating_scores,
        is_sensitive,
        threshold,
        execution_provider,
        inference_ms,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tag(name: &str, confidence: f32) -> ScoredTag {
        ScoredTag {
            name: name.into(),
            confidence,
        }
    }

    fn frame(
        general: Vec<ScoredTag>,
        characters: Vec<ScoredTag>,
        rating: ContentRating,
        is_sensitive: bool,
    ) -> Wd14Prediction {
        Wd14Prediction {
            general,
            characters,
            rating,
            rating_scores: vec![],
            is_sensitive,
            threshold: DEFAULT_THRESHOLD,
            execution_provider: "CPU".into(),
            inference_ms: 10,
        }
    }

    #[test]
    fn aggregate_averages_missing_as_zero() {
        let a = frame(
            vec![tag("blue_hair", 0.90)],
            vec![],
            ContentRating::General,
            false,
        );
        let b = frame(vec![], vec![], ContentRating::General, false);
        let out = aggregate_frame_predictions(&[a, b], DEFAULT_THRESHOLD);
        assert_eq!(out.general.len(), 1);
        assert!((out.general[0].confidence - 0.45).abs() < 1e-5);
        assert_eq!(out.inference_ms, 20);
    }

    #[test]
    fn aggregate_drops_one_frame_flash_below_floor() {
        let a = frame(
            vec![tag("solo", 0.40)],
            vec![],
            ContentRating::General,
            false,
        );
        let b = frame(vec![], vec![], ContentRating::General, false);
        let c = frame(vec![], vec![], ContentRating::General, false);
        let out = aggregate_frame_predictions(&[a, b, c], DEFAULT_THRESHOLD);
        assert!(out.general.is_empty());
    }

    #[test]
    fn aggregate_sensitive_is_or_across_frames() {
        let a = frame(vec![], vec![], ContentRating::General, false);
        let b = frame(vec![], vec![], ContentRating::Explicit, true);
        let out = aggregate_frame_predictions(&[a, b], DEFAULT_THRESHOLD);
        assert!(out.is_sensitive);
        assert_eq!(out.rating, ContentRating::Explicit);
    }

    #[test]
    fn aggregate_character_floor_stays_075() {
        let a = frame(
            vec![],
            vec![tag("example_character", 0.80)],
            ContentRating::General,
            false,
        );
        let b = frame(
            vec![],
            vec![tag("example_character", 0.60)],
            ContentRating::General,
            false,
        );
        let out = aggregate_frame_predictions(&[a, b], DEFAULT_THRESHOLD);
        assert!(out.characters.is_empty());
    }
}
