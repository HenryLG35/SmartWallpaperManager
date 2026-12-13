//! Canonical library storage. JSON values here are row payloads in SQLite, never files.
use rusqlite::{Connection, OptionalExtension};
use serde_json::{json, Value};
use tauri::Manager;
pub mod migration;
mod mutations;
mod snapshot;
#[cfg(test)]
use migration::migrate_legacy;
pub use migration::schema;
pub use mutations::{apply, Change};
pub use snapshot::snapshot;
pub type Result<T> = std::result::Result<T, String>;
pub fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}
pub fn text<'a>(v: &'a Value, key: &str) -> Result<&'a str> {
    v.get(key)
        .and_then(Value::as_str)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| format!("Missing {key}"))
}
pub fn payload(conn: &Connection, table: &str, id: &str) -> Result<Option<Value>> {
    let raw: Option<String> = conn
        .query_row(
            &format!("SELECT metadata FROM {table} WHERE id=?1"),
            [id],
            |r| r.get(0),
        )
        .optional()
        .map_err(err)?
        .flatten();
    raw.map(|s| serde_json::from_str(&s).map_err(err))
        .transpose()
}
#[tauri::command]
pub async fn get_library_snapshot(app: tauri::AppHandle) -> Result<Value> {
    tauri::async_runtime::spawn_blocking(move || {
        let conn = crate::db::open_connection(&app).map_err(err)?;
        snapshot(&conn)
    })
    .await
    .map_err(err)?
}
#[tauri::command]
pub async fn mutate_library(
    app: tauri::AppHandle,
    changes: Vec<Change>,
    reviewed_ids: Vec<String>,
) -> Result<()> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<crate::AppState>();
        let _guard = state.policy.lock().map_err(err)?;
        let conn = crate::db::open_connection(&app).map_err(err)?;
        apply(&conn, &changes, &reviewed_ids)
    })
    .await
    .map_err(err)?
}
#[cfg(test)]
fn typed_snapshot_at(conn: &Connection) -> Result<crate::sync::WallpaperIndex> {
    let mut value = snapshot(conn)?;
    for a in value["tagAssignments"].as_array_mut().unwrap() {
        for (key, default) in [
            ("isAiGenerated", json!(false)),
            ("isOfficialMedia", json!(false)),
            ("subDistributionType", json!("none")),
        ] {
            if a[key].is_null() {
                a[key] = default;
            }
        }
    }
    serde_json::from_value(value).map_err(err)
}
#[cfg(test)]
mod tests;
