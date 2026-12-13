use super::*;
use serde::Deserialize;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Change {
    pub entity: String,
    pub id: String,
    pub tag_id: Option<String>,
    pub before: Option<Value>,
    pub after: Option<Value>,
    #[serde(default)]
    pub patch: bool,
}

pub fn apply(conn: &Connection, changes: &[Change], reviewed: &[String]) -> Result<()> {
    let tx = rusqlite::Transaction::new_unchecked(conn, rusqlite::TransactionBehavior::Immediate)
        .map_err(err)?;
    let initial = snapshot(&tx)?;
    let mut review_state = std::collections::HashMap::new();
    let mut ordered: Vec<_> = changes.iter().collect();
    ordered.sort_by_key(|c| match c.entity.as_str() {
        "tag" => 0,
        "wallpaper" => 1,
        _ => 2,
    });

    for c in ordered {
        let key = match c.entity.as_str() {
            "wallpaper" => "wallpapers",
            "tag" => "tags",
            "assignment" => "tagAssignments",
            _ => return Err("Unknown library entity".into()),
        };
        let current = initial[key].as_array().unwrap().iter().find(|v| {
            if key == "tagAssignments" {
                v["wallpaperId"] == c.id && v["tagId"].as_str() == c.tag_id.as_deref()
            } else {
                v["id"] == c.id
            }
        });
        if !c.patch && !same_optional(current, c.before.as_ref()) {
            return Err(format!(
                "Library changed while editing {}; reload before retrying",
                c.id
            ));
        }

        let next = if c.patch {
            let mut value = current.cloned().ok_or("Entity no longer exists")?;
            for (k, v) in c
                .after
                .as_ref()
                .and_then(Value::as_object)
                .ok_or("Invalid patch")?
            {
                merge_patch(&mut value[k], v);
            }
            Some(value)
        } else {
            match (current, c.before.as_ref(), c.after.as_ref()) {
                (Some(current), Some(before), Some(after)) => {
                    Some(apply_delta(current, before, after))
                }
                _ => c.after.clone(),
            }
        };

        match (c.entity.as_str(), next) {
            ("wallpaper", Some(w)) => {
                review_state.insert(c.id.as_str(), w["needsReview"] == false);
                if text(&w, "id")? != c.id {
                    return Err("Identity cannot change".into());
                }
                if current.is_none() {
                    return Err("Import media before editing it".into());
                }
                if let Some(names) = w["tags"].as_array() {
                    let old_names = current.and_then(|v| v["tags"].as_array());
                    for name in old_names
                        .into_iter()
                        .flatten()
                        .filter(|n| !names.contains(n))
                    {
                        tx.execute(
                            "DELETE FROM tag_assignments \
                             WHERE wallpaper_id=?1 \
                             AND tag_id IN (SELECT id FROM tags WHERE name=?2)",
                            (&c.id, name.as_str()),
                        )
                        .map_err(err)?;
                    }
                    for name in names
                        .iter()
                        .filter(|n| !old_names.is_some_and(|old| old.contains(n)))
                    {
                        if let Some(name) = name.as_str() {
                            super::migration::assign_name(&tx, &c.id, name)?;
                        }
                    }
                }

                // Patch stored metadata so display defaults stay out of the database.
                let mut stored = payload(&tx, "wallpapers", &c.id)?.unwrap_or(json!({}));
                if current.is_some() {
                    if c.patch {
                        merge_patch(&mut stored, c.after.as_ref().ok_or("Invalid patch")?);
                    } else {
                        stored = apply_delta(
                            &stored,
                            c.before.as_ref().ok_or("Missing before")?,
                            c.after.as_ref().ok_or("Missing after")?,
                        );
                    }
                } else {
                    stored = w.clone();
                }
                // Physical identity and eligibility cannot be overwritten by UI payloads.
                stored
                    .as_object_mut()
                    .ok_or("Invalid metadata")?
                    .remove("rotationEligible");
                tx.execute(
                    "UPDATE wallpapers \
                     SET metadata=?1,rating=?2,rotation_eligible=CASE WHEN ?3 THEN 0 ELSE rotation_eligible END \
                     WHERE id=?4 AND deleted_at IS NULL",
                    (
                        stored.to_string(),
                        w["rating"].as_i64(),
                        w["needsReview"] == true,
                        &c.id,
                    ),
                )
                .map_err(err)?;
            }
            ("wallpaper", None) => {
                tx.execute(
                    "UPDATE wallpapers SET deleted_at=datetime('now'),rotation_eligible=0 WHERE id=?1",
                    [&c.id],
                )
                .map_err(err)?;
            }
            ("tag", Some(t)) => {
                if text(&t, "id")? != c.id {
                    return Err("Identity cannot change".into());
                }
                put_tag(&tx, &t)?;
            }
            ("tag", None) => {
                tx.execute("DELETE FROM tag_assignments WHERE tag_id=?1", [&c.id])
                    .map_err(err)?;
                tx.execute("DELETE FROM tags WHERE id=?1", [&c.id])
                    .map_err(err)?;
            }
            ("assignment", Some(a)) => {
                let wid = text(&a, "wallpaperId")?;
                let tid = text(&a, "tagId")?;
                if wid != c.id || Some(tid) != c.tag_id.as_deref() {
                    return Err("Assignment identity cannot change".into());
                }
                if crate::db::find_wallpaper_by_id(&tx, wid)
                    .map_err(err)?
                    .is_none()
                {
                    return Err("Wallpaper missing/deleted".into());
                }
                let found: bool = tx
                    .query_row(
                        "SELECT EXISTS(SELECT 1 FROM tags WHERE id=?1)",
                        [tid],
                        |r| r.get(0),
                    )
                    .map_err(err)?;
                if !found {
                    return Err("Tag missing".into());
                }
                tx.execute(
                    "INSERT INTO tag_assignments(wallpaper_id,tag_id,metadata) \
                     VALUES(?1,?2,?3) \
                     ON CONFLICT(wallpaper_id,tag_id) \
                     DO UPDATE SET metadata=excluded.metadata",
                    (wid, tid, a.to_string()),
                )
                .map_err(err)?;
            }
            ("assignment", None) => {
                tx.execute(
                    "DELETE FROM tag_assignments WHERE wallpaper_id=?1 AND tag_id=?2",
                    (&c.id, &c.tag_id),
                )
                .map_err(err)?;
            }
            _ => unreachable!(),
        }
    }

    for id in reviewed {
        // Review depends on the current edit or SQL state. Legacy flags can be stale.
        let completed = review_state.get(id.as_str()).copied().unwrap_or_else(|| {
            initial["wallpapers"]
                .as_array()
                .unwrap()
                .iter()
                .any(|w| w["id"] == *id && w["needsReview"] == false)
        });
        if !completed {
            return Err("Review must be explicitly completed".into());
        }
        let row = payload(&tx, "wallpapers", id)?.ok_or("Review metadata missing")?;
        if row["needsReview"] != false {
            return Err("Review must be explicitly completed".into());
        }
        if crate::db::find_wallpaper_by_id(&tx, id)
            .map_err(err)?
            .is_none()
        {
            return Err("Cannot review deleted wallpaper".into());
        }
        crate::db::complete_review(&tx, id).map_err(err)?;
    }
    tx.commit().map_err(err)
}

pub fn put_tag(conn: &Connection, t: &Value) -> Result<()> {
    conn.execute(
        "INSERT INTO tags(id,name,category,is_sensitive,metadata) \
         VALUES(?1,?2,?3,?4,?5) \
         ON CONFLICT(id) \
         DO UPDATE SET name=excluded.name,category=excluded.category,is_sensitive=excluded.is_sensitive,metadata=excluded.metadata",
        (
            text(t, "id")?,
            text(t, "name")?,
            text(&t["category"], "type")?,
            t["isSensitive"].as_bool().unwrap_or(false),
            t.to_string(),
        ),
    )
    .map_err(err)?;
    Ok(())
}

fn merge_patch(target: &mut Value, patch: &Value) {
    if let (Some(t), Some(p)) = (target.as_object_mut(), patch.as_object()) {
        for (k, v) in p {
            merge_patch(t.entry(k.clone()).or_insert(Value::Null), v);
        }
    } else {
        *target = patch.clone();
    }
}

// JSON IPC represents all JS numbers as f64; preserve unchanged exact SQL payloads
// (including u64 generation seeds) instead of replacing them from a UI snapshot.
fn same_optional(a: Option<&Value>, b: Option<&Value>) -> bool {
    match (a, b) {
        (Some(a), Some(b)) => same(a, b),
        (None, None) => true,
        _ => false,
    }
}

fn same(a: &Value, b: &Value) -> bool {
    match (a, b) {
        (Value::Number(a), Value::Number(b)) => a.as_f64() == b.as_f64(),
        (Value::Array(a), Value::Array(b)) => {
            a.len() == b.len() && a.iter().zip(b).all(|(a, b)| same(a, b))
        }
        (Value::Object(a), Value::Object(b)) => {
            a.len() == b.len() && a.iter().all(|(k, v)| b.get(k).is_some_and(|b| same(v, b)))
        }
        _ => a == b,
    }
}

fn apply_delta(current: &Value, before: &Value, after: &Value) -> Value {
    if same(before, after) {
        return current.clone();
    }
    if let (Some(c), Some(b), Some(a)) =
        (current.as_object(), before.as_object(), after.as_object())
    {
        let mut out = c.clone();
        for (k, v) in a {
            if b.get(k).is_some_and(|old| same(old, v)) {
                continue;
            }
            out.insert(
                k.clone(),
                apply_delta(
                    c.get(k).unwrap_or(&Value::Null),
                    b.get(k).unwrap_or(&Value::Null),
                    v,
                ),
            );
        }
        // Omitted optional fields are retained; explicitly send null to clear them.
        Value::Object(out)
    } else {
        after.clone()
    }
}
