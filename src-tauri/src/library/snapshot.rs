use super::*;

pub fn snapshot(conn: &Connection) -> Result<Value> {
    if conn.is_autocommit() {
        let tx = conn.unchecked_transaction().map_err(err)?;
        let result = read_snapshot(&tx)?;
        tx.commit().map_err(err)?;
        return Ok(result);
    }
    read_snapshot(conn)
}

fn read_snapshot(conn: &Connection) -> Result<Value> {
    let mut wallpapers = Vec::new();
    for row in crate::db::get_all_wallpapers(conn).map_err(err)? {
        let mut w = payload(conn, "wallpapers", &row.id)?.unwrap_or(json!({}));
        // Required presentation values normalize absent and explicit null alike.
        // dateAdded stays nullable; none of these defaults rewrite stored metadata.
        for (k, v) in [
            ("title", json!(row.filename)),
            (
                "resolution",
                json!(match (row.width, row.height) {
                    (Some(w), Some(h)) => format!("{w}x{h}"),
                    _ => "Unknown".into(),
                }),
            ),
            ("fileSize", json!("Unknown")),
            ("aspectRatio", json!("Unknown")),
            ("dateAdded", Value::Null),
            ("isFavorite", json!(false)),
            ("tags", json!([])),
            ("variants", json!([])),
        ] {
            if w.get(k).is_none_or(Value::is_null) {
                w[k] = v;
            }
        }
        w["id"] = json!(row.id);
        w["mainImageUrl"] = json!(row.path);
        let (hash, ai, portrait): (Option<String>, Option<bool>, Option<bool>) = conn
            .query_row(
                "SELECT hash,is_ai_generated,is_portrait FROM wallpapers WHERE id=?1",
                [&row.id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )
            .map_err(err)?;
        w["path"] = json!(row.path);
        w["hash"] = json!(hash);
        w["width"] = json!(row.width);
        w["height"] = json!(row.height);
        if ai.is_some() || w.get("isAiGenerated").is_none() {
            w["isAiGenerated"] = json!(ai);
        }
        w["isPortrait"] = json!(portrait);
        w["rating"] = json!(row.rating);
        w["rotationEligible"] = json!(row.rotation_eligible);
        w["needsReview"] = json!(!row.rotation_eligible);
        w["tags"] = json!([]);
        if let Some(variants) = w["variants"].as_array_mut() {
            variants.retain(|v| {
                ["id", "label", "thumbnailUrl", "resolution", "fileSize"]
                    .iter()
                    .all(|k| v[*k].is_string())
                    && v["id"] != ""
                    && v["label"] != ""
            });
        }
        if w["variants"].as_array().is_none_or(|v| v.is_empty()) {
            let thumbnail = conn
                .path()
                .and_then(|p| std::path::Path::new(p).parent())
                .map(|p| p.join(".thumbnails").join(format!("{}.png", row.hash)))
                .filter(|p| p.is_file());
            // Original exists independently of thumbnail generation/storage.
            let preview = thumbnail
                .map(|p| p.to_string_lossy().into_owned())
                .unwrap_or_default();
            w["variants"] = json!([{
                "id": "original",
                "label": "Original",
                "thumbnailUrl": preview,
                "resolution": w["resolution"],
                "fileSize": w["fileSize"],
            }]);
        }
        wallpapers.push(w);
    }

    let mut tags = Vec::new();
    let mut stmt = conn
        .prepare("SELECT id,name,category,is_sensitive,metadata FROM tags ORDER BY id")
        .map_err(err)?;
    for result in stmt
        .query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, bool>(3)?,
                r.get::<_, Option<String>>(4)?,
            ))
        })
        .map_err(err)?
    {
        let (id, name, category, sensitive, raw) = result.map_err(err)?;
        let has_payload = raw.is_some();
        let mut t = raw
            .map(|s| serde_json::from_str::<Value>(&s))
            .transpose()
            .map_err(err)?
            .unwrap_or(json!({"customDescription":null,"thumbnailPath":null}));
        t["id"] = json!(id);
        t["name"] = json!(name);
        if t["category"].is_null() {
            t["category"] = json!({"type":category});
        }
        if sensitive {
            t["isSensitive"] = json!(true);
        } else if t.get("isSensitive").is_none() {
            t["isSensitive"] = if has_payload {
                Value::Null
            } else {
                json!(false)
            };
        }
        for key in ["customDescription", "thumbnailPath"] {
            if t.get(key).is_none() {
                t[key] = Value::Null;
            }
        }
        let optional: &[&str] = match t["category"]["type"].as_str() {
            Some("artist") => &["originPlatform", "profileUrl"],
            Some("fictionalCharacter") => &["franchise", "company"],
            _ => &[],
        };
        for key in optional {
            if t["category"].get(*key).is_none() {
                t["category"][*key] = Value::Null;
            }
        }
        tags.push(t);
    }

    let by_id = |items: &Vec<Value>| {
        items
            .iter()
            .enumerate()
            .filter_map(|(i, v)| v["id"].as_str().map(|id| (id.to_owned(), i)))
            .collect::<std::collections::HashMap<_, _>>()
    };
    let wallpaper_positions = by_id(&wallpapers);
    let tag_positions = by_id(&tags);

    let mut assignments = Vec::new();
    let mut stmt = conn
        .prepare(
            "SELECT a.wallpaper_id,a.tag_id,a.metadata \
             FROM tag_assignments a \
             LEFT JOIN wallpapers w ON w.id=a.wallpaper_id \
             WHERE w.deleted_at IS NULL \
             ORDER BY a.wallpaper_id,a.tag_id",
        )
        .map_err(err)?;
    for result in stmt
        .query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, Option<String>>(2)?,
            ))
        })
        .map_err(err)?
    {
        let (wid, tid, raw) = result.map_err(err)?;
        let mut a = raw
            .map(|s| serde_json::from_str::<Value>(&s))
            .transpose()
            .map_err(err)?
            .unwrap_or(json!({
                "isAiGenerated": null,
                "isOfficialMedia": null,
                "subDistributionType": null,
                "sourceChapter": null,
                "pageNumber": null,
                "generationMetadata": null,
            }));
        for key in [
            "isAiGenerated",
            "isOfficialMedia",
            "subDistributionType",
            "sourceChapter",
            "pageNumber",
            "generationMetadata",
        ] {
            if a.get(key).is_none() {
                a[key] = Value::Null;
            }
        }
        a["wallpaperId"] = json!(wid);
        a["tagId"] = json!(tid);
        if let Some(w) = wallpaper_positions
            .get(&wid)
            .and_then(|i| wallpapers.get_mut(*i))
        {
            if let Some(t) = tag_positions.get(&tid).and_then(|i| tags.get(*i)) {
                let names = w["tags"].as_array_mut().ok_or("Invalid wallpaper tags")?;
                if !names.contains(&t["name"]) {
                    names.push(t["name"].clone());
                }
            }
        }
        assignments.push(a);
    }

    Ok(json!({"version":1,"wallpapers":wallpapers,"tags":tags,"tagAssignments":assignments}))
}
