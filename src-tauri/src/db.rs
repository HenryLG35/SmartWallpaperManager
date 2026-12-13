//! SQLite physical media rows and shared AI/tag queries. Rich canonical storage is in library/.
use rusqlite::{Connection, OptionalExtension, Result as SqlResult, Row};
use serde::{Deserialize, Serialize};

use crate::error::{AppError, AppResult};
use crate::sync::{LocalWallpaper, LocalWallpaperVariant};

/// A single wallpaper row. Mirrors the frontend `Wallpaper` type's
/// persistence-relevant fields (not the full gallery-display shape).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Wallpaper {
    pub id: String,
    pub path: String,
    pub filename: String,
    pub hash: String,
    pub rating: Option<u8>,
    pub is_ai_generated: bool,
    /// Explicit review approval; legacy and new records default to pending.
    #[serde(default)]
    pub rotation_eligible: bool,
    /// Pixel width at import. Older rows can lack dimensions.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub width: Option<u32>,
    /// Pixel height at import. Older rows can lack dimensions.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub height: Option<u32>,
    /// `height > width`. Legacy rows default false (treated as landscape).
    #[serde(default)]
    pub is_portrait: bool,
    /// Attached after loading when a cached thumbnail exists on disk.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub thumbnail_path: Option<String>,
}

impl Wallpaper {
    fn from_row(row: &Row) -> SqlResult<Self> {
        Ok(Self {
            id: row.get("id")?,
            path: row.get("path")?,
            filename: row.get("filename")?,
            hash: row.get::<_, Option<String>>("hash")?.unwrap_or_default(),
            rating: row.get::<_, Option<i64>>("rating")?.map(|r| r as u8),
            is_ai_generated: row.get::<_, Option<i64>>("is_ai_generated")?.unwrap_or(0) != 0,
            width: row.get::<_, Option<i64>>("width")?.map(|w| w as u32),
            height: row.get::<_, Option<i64>>("height")?.map(|h| h as u32),
            is_portrait: row.get::<_, Option<i64>>("is_portrait")?.unwrap_or(0) != 0,
            rotation_eligible: row.get::<_, i64>("rotation_eligible")? != 0,
            thumbnail_path: None,
        })
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Tag {
    pub id: String,
    pub name: String,
    pub category: String,
    pub is_sensitive: bool,
}

/// Opens (creating the file if absent) the SQLite database under the app's
/// data directory, at `{app_data_dir}/wallpapers.sqlite3`.
pub fn open_connection(app: &tauri::AppHandle) -> SqlResult<Connection> {
    use tauri::Manager;

    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| rusqlite::Error::ToSqlConversionFailure(Box::new(e)))?;
    std::fs::create_dir_all(&dir)
        .map_err(|e| rusqlite::Error::ToSqlConversionFailure(Box::new(e)))?;
    let conn = Connection::open(dir.join("wallpapers.sqlite3"))?;
    conn.busy_timeout(std::time::Duration::from_secs(5))?;
    init_db(&conn)?;
    conn.pragma_update(None, "foreign_keys", "ON")?;
    Ok(conn)
}

/// Creates the `wallpapers`, `tags`, and `tag_assignments` tables if they do
/// not already exist. Safe to call on every startup.
pub fn init_db(conn: &Connection) -> SqlResult<()> {
    conn.execute_batch(
        "
        CREATE TABLE IF NOT EXISTS wallpapers (
            id              TEXT PRIMARY KEY,
            path            TEXT NOT NULL,
            filename        TEXT NOT NULL,
            hash            TEXT NOT NULL,
            rating          INTEGER,
            is_ai_generated INTEGER NOT NULL DEFAULT 0,
            width           INTEGER,
            height          INTEGER,
            is_portrait     INTEGER NOT NULL DEFAULT 0
        );

        CREATE TABLE IF NOT EXISTS tags (
            id           TEXT PRIMARY KEY,
            name         TEXT NOT NULL,
            category     TEXT NOT NULL,
            is_sensitive INTEGER NOT NULL DEFAULT 0
        );

        CREATE TABLE IF NOT EXISTS tag_assignments (
            wallpaper_id TEXT NOT NULL,
            tag_id       TEXT NOT NULL,
            PRIMARY KEY (wallpaper_id, tag_id),
            FOREIGN KEY (wallpaper_id) REFERENCES wallpapers(id) ON DELETE CASCADE,
            FOREIGN KEY (tag_id) REFERENCES tags(id) ON DELETE CASCADE
        );
        ",
    )?;
    migrate_dimension_columns(conn)?;
    crate::library::schema(conn)?;
    Ok(())
}

/// Additive, serialized migration: never infer approval from legacy tags or ratings.
fn migrate_dimension_columns(conn: &Connection) -> SqlResult<()> {
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS schema_migrations(version INTEGER PRIMARY KEY);",
    )?;
    if conn.query_row(
        "SELECT EXISTS(SELECT 1 FROM schema_migrations WHERE version=1)",
        [],
        |r| r.get::<_, bool>(0),
    )? {
        return Ok(());
    }
    conn.execute_batch("BEGIN IMMEDIATE")?;
    let result = (|| {
        let mut stmt = conn.prepare("PRAGMA table_info(wallpapers)")?;
        let columns = stmt
            .query_map([], |r| r.get::<_, String>(1))?
            .collect::<SqlResult<Vec<_>>>()?;
        for (name, definition) in [
            ("width", "INTEGER"),
            ("height", "INTEGER"),
            ("is_portrait", "INTEGER NOT NULL DEFAULT 0"),
            (
                "rotation_eligible",
                "INTEGER NOT NULL DEFAULT 0 CHECK(rotation_eligible IN (0, 1))",
            ),
        ] {
            if !columns.iter().any(|c| c == name) {
                conn.execute_batch(&format!(
                    "ALTER TABLE wallpapers ADD COLUMN {name} {definition}"
                ))?;
            }
        }
        Ok(())
    })();
    match result {
        Ok(()) => conn.execute_batch("INSERT OR IGNORE INTO schema_migrations VALUES(1); COMMIT"),
        Err(e) => {
            let _ = conn.execute_batch("ROLLBACK");
            Err(e)
        }
    }
}

const WALLPAPER_SELECT: &str =
    "id, path, filename, hash, rating, is_ai_generated, width, height, is_portrait, rotation_eligible";

pub fn complete_review(conn: &Connection, id: &str) -> SqlResult<()> {
    if conn.execute(
        "UPDATE wallpapers SET rotation_eligible = 1 WHERE id = ?1",
        [id],
    )? != 1
    {
        return Err(rusqlite::Error::QueryReturnedNoRows);
    }
    Ok(())
}

// Both the native application policy and rotation SQL reject unresolved tag owners.
const RESTRICTED_TAG: &str = "t.id IS NULL OR t.is_sensitive = 1 OR LOWER(TRIM(t.name)) IN
    ('nsfw','explicit','adult','sensitive')";

pub fn has_sensitive_tags(conn: &Connection, id: &str) -> SqlResult<bool> {
    conn.query_row(
        &format!(
            "SELECT EXISTS(SELECT 1 FROM tag_assignments a LEFT JOIN tags t ON t.id = a.tag_id
        WHERE a.wallpaper_id = ?1 AND ({RESTRICTED_TAG}))"
        ),
        [id],
        |r| r.get(0),
    )
}

#[cfg(test)]
pub fn find_wallpaper_by_path(conn: &Connection, path: &str) -> SqlResult<Option<Wallpaper>> {
    conn.query_row(
        &format!(
            "SELECT {WALLPAPER_SELECT} FROM wallpapers WHERE deleted_at IS NULL AND path = ?1"
        ),
        [path],
        Wallpaper::from_row,
    )
    .optional()
}

pub fn insert_wallpaper(conn: &Connection, wallpaper: &Wallpaper) -> SqlResult<()> {
    conn.execute(
        "INSERT INTO wallpapers (id, path, filename, hash, rating, is_ai_generated, width, height, is_portrait)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
        (
            &wallpaper.id,
            &wallpaper.path,
            &wallpaper.filename,
            &wallpaper.hash,
            wallpaper.rating.map(|r| r as i64),
            wallpaper.is_ai_generated as i64,
            wallpaper.width.map(|w| w as i64),
            wallpaper.height.map(|h| h as i64),
            wallpaper.is_portrait as i64,
        ),
    )?;
    Ok(())
}

pub fn get_all_wallpapers(conn: &Connection) -> SqlResult<Vec<Wallpaper>> {
    let mut stmt = conn.prepare(&format!(
        "SELECT {WALLPAPER_SELECT} FROM wallpapers WHERE deleted_at IS NULL"
    ))?;
    let result = stmt.query_map([], Wallpaper::from_row)?.collect();
    result
}

/// Look up duplicates, including deleted rows.
pub fn find_wallpaper_by_hash(conn: &Connection, hash: &str) -> SqlResult<Option<Wallpaper>> {
    conn.query_row(
        &format!("SELECT {WALLPAPER_SELECT} FROM wallpapers WHERE hash = ?1"),
        [hash],
        Wallpaper::from_row,
    )
    .optional()
}

/// Look up a wallpaper by primary key (`id` == content hash for ingested rows).
pub fn find_wallpaper_by_id(conn: &Connection, id: &str) -> SqlResult<Option<Wallpaper>> {
    conn.query_row(
        &format!("SELECT {WALLPAPER_SELECT} FROM wallpapers WHERE deleted_at IS NULL AND id = ?1"),
        [id],
        Wallpaper::from_row,
    )
    .optional()
}

/// Upserting a tag preserves an existing sensitivity flag.
pub fn upsert_tag(conn: &Connection, tag: &Tag) -> SqlResult<()> {
    conn.execute(
        "INSERT INTO tags (id, name, category, is_sensitive)
         VALUES (?1, ?2, ?3, ?4)
         ON CONFLICT(id) DO UPDATE SET
            name = tags.name,
            category = tags.category,
            is_sensitive = MAX(tags.is_sensitive, excluded.is_sensitive)",
        (&tag.id, &tag.name, &tag.category, tag.is_sensitive as i64),
    )?;
    Ok(())
}

pub fn insert_assignment(conn: &Connection, wallpaper_id: &str, tag_id: &str) -> SqlResult<()> {
    conn.execute(
        "INSERT OR IGNORE INTO tag_assignments (wallpaper_id, tag_id) VALUES (?1, ?2)",
        (wallpaper_id, tag_id),
    )?;
    Ok(())
}

/// Pick an approved wallpaper matching all included tags and no excluded or
/// restricted tags. Match names or IDs without regard to case. Try the
/// preferred orientation first, then allow either orientation.
pub fn get_random_wallpaper(
    conn: &Connection,
    included_tags: &[String],
    excluded_tags: &[String],
    is_portrait: Option<bool>,
) -> AppResult<Option<LocalWallpaper>> {
    if let Some(portrait) = is_portrait {
        if let Some(row) =
            rotation_candidate(conn, included_tags, excluded_tags, Some(portrait), None)?
        {
            return Ok(Some(row_to_local(conn, row)?));
        }
    }
    match rotation_candidate(conn, included_tags, excluded_tags, None, None)? {
        Some(wallpaper) => Ok(Some(row_to_local(conn, wallpaper)?)),
        None => Ok(None),
    }
}

pub(crate) fn rotation_candidate(
    conn: &Connection,
    included_tags: &[String],
    excluded_tags: &[String],
    is_portrait: Option<bool>,
    candidate_id: Option<&str>,
) -> AppResult<Option<Wallpaper>> {
    let mut sql = format!(
        "SELECT {WALLPAPER_SELECT}
         FROM wallpapers w
         WHERE w.rotation_eligible = 1 AND w.deleted_at IS NULL
             AND lower(w.path) NOT LIKE '%.mp4' AND lower(w.path) NOT LIKE '%.webm' AND lower(w.path) NOT LIKE '%.mov' "
    );
    let mut params: Vec<String> = Vec::new();

    for raw in included_tags {
        let key = raw.trim().to_lowercase();
        if key.is_empty() {
            continue;
        }
        sql.push_str(
            " AND EXISTS (
                SELECT 1 FROM tag_assignments ta
                JOIN tags t ON t.id = ta.tag_id
                WHERE ta.wallpaper_id = w.id
                  AND (LOWER(t.name) = ? OR LOWER(t.id) = ?)
              )",
        );
        params.push(key);
    }

    for raw in excluded_tags {
        let key = raw.trim().to_lowercase();
        if key.is_empty() {
            continue;
        }
        sql.push_str(
            " AND NOT EXISTS (
                SELECT 1 FROM tag_assignments ta
                JOIN tags t ON t.id = ta.tag_id
                WHERE ta.wallpaper_id = w.id
                  AND (LOWER(t.name) = ? OR LOWER(t.id) = ?)
              )",
        );
        params.push(key);
    }

    sql.push_str(&format!(
        " AND NOT EXISTS (
            SELECT 1 FROM tag_assignments ta
            LEFT JOIN tags t ON t.id = ta.tag_id
            WHERE ta.wallpaper_id = w.id AND ({RESTRICTED_TAG})
          )"
    ));

    if let Some(portrait) = is_portrait {
        // COALESCE has no column affinity; the existing string binding needs an explicit cast.
        sql.push_str(" AND COALESCE(w.is_portrait, 0) = CAST(? AS INTEGER)");
        params.push(if portrait { "1".into() } else { "0".into() });
    }

    // Each EXISTS clause uses two `?` (name OR id). The optional orientation
    // filter is a single trailing `?` stored last in `params`.
    let mut bind: Vec<String> = Vec::new();
    let tag_keys = if is_portrait.is_some() {
        params.len().saturating_sub(1)
    } else {
        params.len()
    };
    for key in &params[..tag_keys] {
        bind.push(key.clone());
        bind.push(key.clone());
    }
    if is_portrait.is_some() {
        if let Some(flag) = params.last() {
            bind.push(flag.clone());
        }
    }

    if let Some(id) = candidate_id {
        sql.push_str(" AND w.id = ?");
        bind.push(id.to_owned());
    } else {
        sql.push_str(" ORDER BY RANDOM() LIMIT 1");
    }

    let mut stmt = conn
        .prepare(&sql)
        .map_err(|e| AppError::Internal(e.to_string()))?;
    stmt.query_row(rusqlite::params_from_iter(bind.iter()), Wallpaper::from_row)
        .optional()
        .map_err(|e| AppError::Internal(e.to_string()))
}

fn tag_names_for(conn: &Connection, wallpaper_id: &str) -> AppResult<Vec<String>> {
    let mut stmt = conn
        .prepare(
            "SELECT t.name FROM tags t
             JOIN tag_assignments ta ON ta.tag_id = t.id
             WHERE ta.wallpaper_id = ?1
             ORDER BY t.name",
        )
        .map_err(|e| AppError::Internal(e.to_string()))?;
    let names = stmt
        .query_map([wallpaper_id], |row| row.get::<_, String>(0))
        .map_err(|e| AppError::Internal(e.to_string()))?
        .collect::<SqlResult<Vec<String>>>()
        .map_err(|e| AppError::Internal(e.to_string()))?;
    Ok(names)
}

fn row_to_local(conn: &Connection, wallpaper: Wallpaper) -> AppResult<LocalWallpaper> {
    let tags = tag_names_for(conn, &wallpaper.id)?;
    let title = wallpaper
        .filename
        .rsplit_once('.')
        .map(|(stem, _)| stem)
        .unwrap_or(&wallpaper.filename)
        .to_string();
    let resolution = match (wallpaper.width, wallpaper.height) {
        (Some(w), Some(h)) => format!("{w}×{h}"),
        _ => "Unknown".into(),
    };
    let aspect_ratio = if wallpaper.is_portrait {
        "Portrait".into()
    } else {
        "Landscape".into()
    };
    Ok(LocalWallpaper {
        id: wallpaper.id.clone(),
        title,
        resolution: resolution.clone(),
        file_size: "—".into(),
        aspect_ratio,
        date_added: None,
        is_favorite: false,
        tags,
        main_image_url: wallpaper.path.clone(),
        variants: vec![LocalWallpaperVariant {
            id: "v1".into(),
            label: "Original".into(),
            thumbnail_url: wallpaper.path,
            resolution,
            file_size: "—".into(),
        }],
        rating: wallpaper.rating,
        needs_review: None,
    })
}

#[cfg(test)]
mod rotation_query_tests {
    use super::*;

    fn wp(id: &str, filename: &str, portrait: bool) -> Wallpaper {
        let (width, height) = if portrait {
            (Some(1080), Some(1920))
        } else {
            (Some(1920), Some(1080))
        };
        Wallpaper {
            id: id.into(),
            path: format!("/vault/{filename}"),
            filename: filename.into(),
            hash: id.into(),
            rating: Some(4),
            is_ai_generated: false,
            rotation_eligible: false,
            width,
            height,
            is_portrait: portrait,
            thumbnail_path: None,
        }
    }

    fn seed() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        init_db(&conn).unwrap();

        let scenery = wp("hash-scenery", "lake.jpg", false);
        let mut anime = wp("hash-anime", "illustration.jpg", true);
        anime.rating = Some(5);
        let mut flagged = wp("hash-flagged", "flagged.jpg", false);
        flagged.rating = None;
        insert_wallpaper(&conn, &scenery).unwrap();
        insert_wallpaper(&conn, &anime).unwrap();
        insert_wallpaper(&conn, &flagged).unwrap();
        for id in [&scenery.id, &anime.id, &flagged.id] {
            complete_review(&conn, id).unwrap();
        }

        upsert_tag(
            &conn,
            &Tag {
                id: "tag-scenery".into(),
                name: "scenery".into(),
                category: "descriptory".into(),
                is_sensitive: false,
            },
        )
        .unwrap();
        upsert_tag(
            &conn,
            &Tag {
                id: "tag-anime".into(),
                name: "anime".into(),
                category: "descriptory".into(),
                is_sensitive: false,
            },
        )
        .unwrap();
        upsert_tag(
            &conn,
            &Tag {
                id: "tag-wd14-sensitive".into(),
                name: "sensitive".into(),
                category: "descriptory".into(),
                is_sensitive: true,
            },
        )
        .unwrap();

        insert_assignment(&conn, "hash-scenery", "tag-scenery").unwrap();
        insert_assignment(&conn, "hash-anime", "tag-anime").unwrap();
        insert_assignment(&conn, "hash-flagged", "tag-anime").unwrap();
        insert_assignment(&conn, "hash-flagged", "tag-wd14-sensitive").unwrap();
        conn
    }

    #[test]
    fn dispatch_rejects_a_changed_rule_or_assignment() {
        let conn = seed();
        let included = vec!["scenery".to_string()];
        let selected = get_random_wallpaper(&conn, &included, &[], None)
            .unwrap()
            .unwrap();
        let matches = |inc: &[String], exc: &[String]| {
            rotation_candidate(&conn, inc, exc, None, Some(&selected.id))
                .unwrap()
                .is_some()
        };
        assert!(matches(&included, &[]));
        assert!(!matches(&[], &included));
        assert!(!matches(&["anime".into()], &[]));
        conn.execute(
            "DELETE FROM tag_assignments WHERE wallpaper_id=?1",
            [&selected.id],
        )
        .unwrap();
        assert!(!matches(&included, &[]));
    }

    #[test]
    fn included_tag_selects_matching_row() {
        let conn = seed();
        let pick = get_random_wallpaper(&conn, &["anime".into()], &[], None)
            .unwrap()
            .unwrap();
        assert_eq!(pick.id, "hash-anime");
        assert!(pick.tags.iter().any(|t| t.eq_ignore_ascii_case("anime")));
    }

    #[test]
    fn excluded_tag_drops_matches() {
        let conn = seed();
        let pick = get_random_wallpaper(&conn, &["anime".into()], &["sensitive".into()], None)
            .unwrap()
            .unwrap();
        assert_eq!(pick.id, "hash-anime");
    }

    #[test]
    fn rotation_excludes_restricted_and_unresolved_assignments() {
        let conn = seed();
        let excluded = |id| {
            assert!(rotation_candidate(&conn, &[], &[], None, Some(id))
                .unwrap()
                .is_none());
            assert!(has_sensitive_tags(&conn, id).unwrap());
        };
        excluded("hash-flagged");
        assert!(
            get_random_wallpaper(&conn, &["sensitive".into()], &[], None)
                .unwrap()
                .is_none()
        );
        conn.execute(
            "UPDATE tags SET name='  Explicit  ' WHERE id='tag-anime'",
            [],
        )
        .unwrap();
        excluded("hash-anime");
        conn.execute_batch("PRAGMA foreign_keys=OFF; DELETE FROM tags WHERE id='tag-scenery';")
            .unwrap();
        excluded("hash-scenery");
    }

    #[test]
    fn scenery_rule_does_not_return_anime_only_row() {
        let conn = seed();
        let pick = get_random_wallpaper(&conn, &["scenery".into()], &[], None)
            .unwrap()
            .unwrap();
        assert_eq!(pick.title, "lake");
    }

    #[test]
    fn no_match_returns_none() {
        let conn = seed();
        let pick = get_random_wallpaper(&conn, &["cyberpunk".into()], &[], None).unwrap();
        assert!(pick.is_none());
    }

    #[test]
    fn all_included_tags_must_match() {
        let conn = seed();
        let pick =
            get_random_wallpaper(&conn, &["anime".into(), "scenery".into()], &[], None).unwrap();
        assert!(pick.is_none());
    }

    #[test]
    fn portrait_bias_prefers_taller_row() {
        let conn = seed();
        // Assert the preferred query itself succeeds, not a lucky random fallback.
        assert_eq!(
            rotation_candidate(&conn, &[], &[], Some(true), None)
                .unwrap()
                .unwrap()
                .id,
            "hash-anime"
        );
        let pick = get_random_wallpaper(&conn, &[], &[], Some(true))
            .unwrap()
            .unwrap();
        assert_eq!(pick.id, "hash-anime");
        assert_eq!(pick.aspect_ratio, "Portrait");
    }

    #[test]
    fn portrait_bias_falls_back_when_no_match() {
        let conn = seed();
        // scenery is landscape-only; portrait filter misses, then fallback.
        let pick = get_random_wallpaper(&conn, &["scenery".into()], &[], Some(true))
            .unwrap()
            .unwrap();
        assert_eq!(pick.id, "hash-scenery");
    }
}

#[cfg(test)]
#[path = "db_tests.rs"]
mod db_tests;
