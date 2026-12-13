use super::*;

#[test]
fn absent_variants_and_dates_have_safe_views_without_mutating_storage() {
    let c = connection();
    sql(&c, "x", false);
    for variants in [Value::Null, json!([]), json!([null, {"id":"broken"}])] {
        let stored = json!({"variants":variants,"dateAdded":null});
        c.execute(
            "UPDATE wallpapers SET metadata=?1,rating=NULL WHERE id='x'",
            [stored.to_string()],
        )
        .unwrap();
        let view = row(&c, "x");
        assert_eq!(view["variants"][0]["label"], "Original");
        assert_eq!(view["variants"][0]["thumbnailUrl"], "");
        assert!(view["dateAdded"].is_null());
        assert_eq!(payload(&c, "wallpapers", "x").unwrap().unwrap(), stored);
        let _: crate::sync::LocalWallpaper = serde_json::from_value(view).unwrap();
    }
    c.execute(
        "UPDATE wallpapers SET metadata=?1,rating=NULL WHERE id='x'",
        [json!({"dateAdded":"2025-02-03"}).to_string()],
    )
    .unwrap();
    assert_eq!(row(&c, "x")["dateAdded"], "2025-02-03");
}

#[test]
fn unrelated_edits_and_native_patches_do_not_store_projection_defaults() {
    let c = connection();
    sql(&c, "x", false);
    for stored in [
        json!({}),
        json!({"dateAdded":null,"fileSize":null,"aspectRatio":null,"variants":[]}),
    ] {
        c.execute(
            "UPDATE wallpapers SET metadata=?1,rating=NULL WHERE id='x'",
            [stored.to_string()],
        )
        .unwrap();
        let before = row(&c, "x");
        assert!(before["dateAdded"].is_null());
        if stored.get("fileSize").is_none() {
            assert_eq!(before["fileSize"], "Unknown");
            assert_eq!(before["aspectRatio"], "Unknown");
        }
        let mut after = before.clone();
        after["rating"] = json!(1);
        apply(&c, &[change("wallpaper", Some(before), Some(after))], &[]).unwrap();
        let mut expected = stored.clone();
        expected["rating"] = json!(1);
        assert_eq!(payload(&c, "wallpapers", "x").unwrap().unwrap(), expected);
        apply(
            &c,
            &[Change {
                entity: "wallpaper".into(),
                id: "x".into(),
                tag_id: None,
                before: None,
                after: Some(json!({"isFavorite":true})),
                patch: true,
            }],
            &[],
        )
        .unwrap();
        expected["isFavorite"] = json!(true);
        assert_eq!(payload(&c, "wallpapers", "x").unwrap().unwrap(), expected);
        assert!(
            !db::find_wallpaper_by_id(&c, "x")
                .unwrap()
                .unwrap()
                .rotation_eligible
        );
    }
}

#[test]
fn explicit_null_display_fields_deserialize_without_persisting_defaults() {
    let c = connection();
    sql(&c, "null-display", false);
    c.execute(
        "UPDATE wallpapers SET width=NULL,height=NULL WHERE id='null-display'",
        [],
    )
    .unwrap();
    let stored = json!({"title":null,"resolution":null,"fileSize":null,"aspectRatio":null,
        "isFavorite":null,"tags":null,"variants":null,"dateAdded":null});
    let raw = stored.to_string();
    c.execute(
        "UPDATE wallpapers SET metadata=?1 WHERE id='null-display'",
        [&raw],
    )
    .unwrap();
    let typed = super::super::typed_snapshot_at(&c).unwrap();
    let w = &typed.wallpapers[0];
    assert_eq!(w.title, "original.jpg");
    assert_eq!(w.resolution, "Unknown");
    assert_eq!(w.file_size, "Unknown");
    assert_eq!(w.aspect_ratio, "Unknown");
    assert!(!w.is_favorite);
    assert!(w.tags.is_empty());
    assert!(w.date_added.is_none());
    assert_eq!(w.variants.len(), 1);
    assert_eq!(w.variants[0].label, "Original");
    let unchanged: String = c
        .query_row(
            "SELECT metadata FROM wallpapers WHERE id='null-display'",
            [],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(unchanged, raw);
    let before = row(&c, "null-display");
    let mut after = before.clone();
    after["rating"] = json!(3);
    apply(&c, &[change("wallpaper", Some(before), Some(after))], &[]).unwrap();
    let mut expected = stored;
    expected["rating"] = json!(3);
    assert_eq!(
        payload(&c, "wallpapers", "null-display").unwrap().unwrap(),
        expected
    );
}
