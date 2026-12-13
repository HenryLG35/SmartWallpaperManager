use super::tagger::Wd14Prediction;
use std::path::Path;

/// Score an image or average scores over three video frames. Missing tags
/// count as zero. A sensitive rating on any frame flags the whole clip.
pub fn predict(
    app: tauri::AppHandle,
    wallpaper_id: String,
    threshold: Option<f32>,
) -> Result<Wd14Prediction, String> {
    let conn = crate::db::open_connection(&app).map_err(crate::library::err)?;
    let image_path = crate::db::find_wallpaper_by_id(&conn, &wallpaper_id)
        .map_err(crate::library::err)?
        .ok_or("Missing image")?
        .path;
    drop(conn);
    let infer = crate::temporary::InferenceInput::open(&app, Path::new(&image_path))?;
    let infer_path = infer.path();

    let threshold = threshold.unwrap_or(crate::ai::tagger::DEFAULT_THRESHOLD);
    let tagger = crate::ai::tagger::shared(&app)?;

    let prediction = if crate::media::is_video_path(infer_path) {
        let frames = crate::media::extract_video_keyframes(
            &app,
            infer_path,
            crate::media::DEFAULT_KEYFRAME_COUNT,
        )
        .map_err(Into::<String>::into)?;

        let mut preds = Vec::with_capacity(frames.paths().len());
        for frame in frames.paths() {
            let pred = tagger
                .predict(frame, threshold)
                .map_err(Into::<String>::into)?;
            preds.push(pred);
        }
        crate::ai::tagger::aggregate_frame_predictions(&preds, threshold)
    } else {
        tagger
            .predict(infer_path, threshold)
            .map_err(Into::<String>::into)?
    };

    Ok(prediction)
}
