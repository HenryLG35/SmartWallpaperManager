use super::*;
#[cfg(test)]
use std::path::Path;

pub fn schema(conn: &Connection) -> rusqlite::Result<()> {
    let version: i64 = conn.query_row(
        "SELECT COALESCE(MAX(version),0) FROM schema_migrations",
        [],
        |r| r.get(0),
    )?;
    if version > 2 {
        return Err(rusqlite::Error::InvalidParameterName(
            "Database schema is newer than this application".into(),
        ));
    }
    if version == 2 {
        return Ok(());
    }
    let foreign_keys: bool = conn.pragma_query_value(None, "foreign_keys", |r| r.get(0))?;
    conn.pragma_update(None, "foreign_keys", false)?;
    let result = (|| {
        let tx =
            rusqlite::Transaction::new_unchecked(conn, rusqlite::TransactionBehavior::Immediate)?;
        if !tx.query_row(
            "SELECT EXISTS(SELECT 1 FROM schema_migrations WHERE version=2)",
            [],
            |r| r.get::<_, bool>(0),
        )? {
            tx.execute_batch("CREATE TABLE wallpapers_v2(
            id TEXT PRIMARY KEY, path TEXT NOT NULL, filename TEXT NOT NULL, hash TEXT,
            rating INTEGER, is_ai_generated INTEGER, width INTEGER, height INTEGER,
            is_portrait INTEGER, rotation_eligible INTEGER NOT NULL DEFAULT 0 CHECK(rotation_eligible IN (0,1)),
            metadata TEXT, deleted_at TEXT);
            INSERT INTO wallpapers_v2(id,path,filename,hash,rating,is_ai_generated,width,height,is_portrait,rotation_eligible)
            SELECT id,path,filename,hash,rating,is_ai_generated,width,height,is_portrait,rotation_eligible FROM wallpapers;
            DROP TABLE wallpapers;
            ALTER TABLE wallpapers_v2 RENAME TO wallpapers;
            ALTER TABLE tags ADD COLUMN metadata TEXT;
            ALTER TABLE tag_assignments ADD COLUMN metadata TEXT;
            INSERT INTO schema_migrations VALUES(2);")?;
        }
        tx.commit()
    })();
    conn.pragma_update(None, "foreign_keys", foreign_keys)?;
    result
}

#[cfg(test)]
pub fn migrate_legacy(conn: &Connection, path: &Path) -> Result<()> {
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS library_migrations(version INTEGER PRIMARY KEY); CREATE TABLE IF NOT EXISTS migration_sources(source TEXT PRIMARY KEY,payload TEXT NOT NULL);",
    )
    .map_err(err)?;
    let tx = rusqlite::Transaction::new_unchecked(conn, rusqlite::TransactionBehavior::Immediate)
        .map_err(err)?;
    if tx
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM library_migrations WHERE version=1)",
            [],
            |r| r.get::<_, bool>(0),
        )
        .map_err(err)?
    {
        return Ok(());
    }
    let legacy = match std::fs::metadata(path) {
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
            json!({"version":1,"wallpapers":[],"tags":[],"tagAssignments":[]})
        }
        Err(e) => return Err(err(e)),
        Ok(m) if !m.is_file() => return Err("Legacy index is not a regular file".into()),
        Ok(_) => {
            serde_json::from_slice::<Value>(&std::fs::read(path).map_err(err)?).map_err(err)?
        }
    };
    import(&tx, &legacy)?;
    tx.execute("INSERT INTO library_migrations VALUES(1)", [])
        .map_err(err)?;
    tx.commit().map_err(err)
}

#[cfg(test)]
pub fn import(conn: &Connection, legacy: &Value) -> Result<()> {
    conn.execute_batch("CREATE TABLE IF NOT EXISTS migration_sources(source TEXT PRIMARY KEY, payload TEXT NOT NULL);").map_err(err)?;
    for key in ["wallpapers", "tags", "tagAssignments"] {
        if !legacy[key].is_array() {
            return Err(format!("Invalid legacy {key}"));
        }
    }
    conn.execute(
        "INSERT OR IGNORE INTO migration_sources VALUES('legacy-index',?1)",
        [legacy.to_string()],
    )
    .map_err(err)?;
    conn.execute(
        "INSERT OR IGNORE INTO migration_sources VALUES('sql-before-import',?1)",
        [snapshot(conn)?.to_string()],
    )
    .map_err(err)?;
    for w in legacy["wallpapers"].as_array().unwrap() {
        let id = text(w, "id")?;
        for field in ["tags", "variants"] {
            if !w[field].is_array() {
                return Err(format!(
                    "Invalid legacy wallpaper {id}: {field} must be an array"
                ));
            }
        }
        let exists: bool = conn
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM wallpapers WHERE id=?1)",
                [id],
                |r| r.get(0),
            )
            .map_err(err)?;
        if !exists {
            insert_media(conn, w)?;
        }
        let deleted: bool = conn
            .query_row(
                "SELECT deleted_at IS NOT NULL FROM wallpapers WHERE id=?1",
                [id],
                |r| r.get(0),
            )
            .map_err(err)?;
        if deleted {
            continue;
        }
        let mut merged = payload(conn, "wallpapers", id)?.unwrap_or(json!({}));
        merge_missing(&mut merged, w);
        conn.execute(
            "UPDATE wallpapers SET metadata=?1, rating=COALESCE(?2,rating) WHERE id=?3",
            (merged.to_string(), w["rating"].as_i64(), id),
        )
        .map_err(err)?;
    }
    for t in legacy["tags"].as_array().unwrap() {
        let id = text(t, "id")?;
        let mut value = payload(conn, "tags", id)?.unwrap_or(json!({}));
        merge_missing(&mut value, t);
        normalize_category(&mut value["category"]);
        let sensitive: bool = conn
            .query_row("SELECT is_sensitive FROM tags WHERE id=?1", [id], |r| {
                r.get(0)
            })
            .optional()
            .map_err(err)?
            .unwrap_or(false);
        if sensitive {
            value["isSensitive"] = json!(true);
        }
        super::mutations::put_tag(conn, &value)?;
    }
    for a in legacy["tagAssignments"].as_array().unwrap() {
        let wid = text(a, "wallpaperId")?;
        let tid = text(a, "tagId")?;
        let previous: Option<String> = conn
            .query_row(
                "SELECT metadata FROM tag_assignments WHERE wallpaper_id=?1 AND tag_id=?2",
                (wid, tid),
                |r| r.get(0),
            )
            .optional()
            .map_err(err)?
            .flatten();
        let mut value = previous
            .map(|s| serde_json::from_str(&s))
            .transpose()
            .map_err(err)?
            .unwrap_or(json!({}));
        merge_missing(&mut value, a);
        conn.execute("INSERT INTO tag_assignments(wallpaper_id,tag_id,metadata) VALUES(?1,?2,?3) ON CONFLICT(wallpaper_id,tag_id) DO UPDATE SET metadata=excluded.metadata",(wid,tid,value.to_string())).map_err(err)?;
    }
    for w in legacy["wallpapers"].as_array().unwrap() {
        if crate::db::find_wallpaper_by_id(conn, text(w, "id")?)
            .map_err(err)?
            .is_some()
        {
            for name in w["tags"].as_array().into_iter().flatten() {
                if let Some(name) = name.as_str() {
                    assign_name(conn, text(w, "id")?, name)?;
                }
            }
        }
    }
    Ok(())
}
/// Existing canonical values win; missing/null fields take non-null legacy values.
/// Raw conflicting sources remain recoverable in migration_sources.
#[cfg(test)]
fn merge_missing(dest: &mut Value, source: &Value) {
    if let (Some(d), Some(s)) = (dest.as_object_mut(), source.as_object()) {
        for (k, v) in s {
            match d.get_mut(k) {
                Some(existing) if !existing.is_null() => merge_missing(existing, v),
                _ => {
                    d.insert(k.clone(), v.clone());
                }
            }
        }
    }
}
#[cfg(test)]
pub fn insert_media(conn: &Connection, w: &Value) -> Result<()> {
    let id = text(w, "id")?;
    let path = text(w, "mainImageUrl")?;
    let filename = Path::new(path)
        .file_name()
        .and_then(|v| v.to_str())
        .unwrap_or(path);
    // Unknown legacy hash/dimensions/classification remain SQL NULL.
    conn.execute("INSERT INTO wallpapers(id,path,filename,hash,rotation_eligible,metadata) VALUES(?1,?2,?3,NULL,0,?4)",(id,path,filename,w.to_string())).map_err(err)?;
    Ok(())
}

pub fn assign_name(conn: &Connection, wallpaper_id: &str, name: &str) -> Result<()> {
    use sha2::{Digest, Sha256};
    let existing: Option<String> = conn
        .query_row(
            "SELECT id FROM tags WHERE LOWER(name)=LOWER(?1) ORDER BY id LIMIT 1",
            [name],
            |r| r.get(0),
        )
        .optional()
        .map_err(err)?;
    let id = existing.unwrap_or_else(|| {
        format!(
            "tag-legacy-{:x}",
            Sha256::digest(name.to_lowercase().as_bytes())
        )
    });
    conn.execute(
        "INSERT OR IGNORE INTO tags(id,name,category,is_sensitive) VALUES(?1,?2,'descriptory',0)",
        (&id, name),
    )
    .map_err(err)?;
    crate::db::insert_assignment(conn, wallpaper_id, &id).map_err(err)
}

#[cfg(test)]
fn normalize_category(category: &mut Value) {
    if let Some(c) = category.as_object_mut() {
        for (old, new) in [
            ("origin_platform", "originPlatform"),
            ("profile_url", "profileUrl"),
        ] {
            if let Some(value) = c.remove(old) {
                if c.get(new).is_none_or(Value::is_null) {
                    c.insert(new.into(), value);
                }
            }
        }
    }
}
