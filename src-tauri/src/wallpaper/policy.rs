use crate::{db, runtime_policy::RuntimePolicy};
/// Sole native application policy; no legacy-file dependency after migration.
pub fn check(
    conn: &rusqlite::Connection,
    id: &str,
    state: &RuntimePolicy,
    automatic: bool,
) -> Result<db::Wallpaper, String> {
    let row = db::find_wallpaper_by_id(conn, id)
        .map_err(|e| e.to_string())?
        .ok_or("Wallpaper missing or deleted")?;
    let sensitive = db::has_sensitive_tags(conn, id).map_err(|e| e.to_string())?;
    state.check(automatic, row.rotation_eligible, sensitive)?;
    Ok(row)
}
