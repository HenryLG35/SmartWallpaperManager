use super::*;

#[test]
fn schema_failure_restores_parent_rows_and_foreign_keys() {
    let c = Connection::open_in_memory().unwrap();
    c.execute_batch("PRAGMA foreign_keys=ON;
    CREATE TABLE schema_migrations(version INTEGER PRIMARY KEY);
    INSERT INTO schema_migrations VALUES(1);
    CREATE TABLE wallpapers(id TEXT PRIMARY KEY,path TEXT,filename TEXT,hash TEXT,rating INTEGER,is_ai_generated INTEGER,width INTEGER,height INTEGER,is_portrait INTEGER,rotation_eligible INTEGER);
    CREATE TABLE tags(id TEXT PRIMARY KEY,name TEXT,category TEXT,is_sensitive INTEGER);
    CREATE TABLE tag_assignments(wallpaper_id TEXT,tag_id TEXT,PRIMARY KEY(wallpaper_id,tag_id),FOREIGN KEY(wallpaper_id) REFERENCES wallpapers(id) ON DELETE CASCADE,FOREIGN KEY(tag_id) REFERENCES tags(id));
    INSERT INTO wallpapers VALUES('x','path','file','hash',5,1,10,20,1,1);
    INSERT INTO tags VALUES('t','tag','descriptory',0);
    INSERT INTO tag_assignments VALUES('x','t');
    CREATE TRIGGER fail_version BEFORE INSERT ON schema_migrations WHEN NEW.version=2 BEGIN SELECT RAISE(ABORT,'injected migration failure'); END;").unwrap();
    assert!(schema(&c).is_err());
    assert!(c
        .pragma_query_value(None, "foreign_keys", |r| r.get::<_, bool>(0))
        .unwrap());
    assert_eq!(
        c.query_row("SELECT count(*) FROM tag_assignments", [], |r| r
            .get::<_, i64>(0))
            .unwrap(),
        1
    );
    assert_eq!(
        c.query_row(
            "SELECT rotation_eligible FROM wallpapers WHERE id='x'",
            [],
            |r| r.get::<_, i64>(0)
        )
        .unwrap(),
        1
    );
    c.execute_batch("DROP TRIGGER fail_version").unwrap();
    schema(&c).unwrap();
    schema(&c).unwrap();
    assert_eq!(
        c.query_row("SELECT count(*) FROM tag_assignments", [], |r| r
            .get::<_, i64>(0))
            .unwrap(),
        1
    );
    assert_eq!(
        c.query_row("SELECT count(*) FROM pragma_foreign_key_check", [], |r| r
            .get::<_, i64>(
            0
        ))
        .unwrap(),
        0
    );
}

#[test]
fn conflicts_are_deterministic_and_sensitive_flags_are_conservative() {
    let c = connection();
    sql(&c, "x", false);
    db::upsert_tag(
        &c,
        &db::Tag {
            id: "same".into(),
            name: "SQL name".into(),
            category: "descriptory".into(),
            is_sensitive: true,
        },
    )
    .unwrap();
    db::insert_assignment(&c, "x", "same").unwrap();
    let mut legacy_tag = tag("same");
    legacy_tag["name"] = json!("Rich name");
    legacy_tag["category"] = json!({"type":"artist","originPlatform":"preserved"});
    let source = legacy(
        vec![media("x")],
        vec![legacy_tag],
        vec![json!({"wallpaperId":"x","tagId":"same","pageNumber":null,"sourceChapter":"chapter"})],
    );
    let file = import_file(&c, &source);
    let first = snapshot(&c).unwrap();
    migrate_legacy(&c, &file.paths()[0]).unwrap();
    assert_eq!(first, snapshot(&c).unwrap());
    assert_eq!(first["tags"][0]["name"], "Rich name");
    assert_eq!(first["tags"][0]["isSensitive"], true);
    assert_eq!(first["tags"][0]["category"]["originPlatform"], "preserved");
    assert_eq!(first["tagAssignments"].as_array().unwrap().len(), 1);
    assert_eq!(first["wallpapers"][0]["needsReview"], true);
}

#[test]
fn unrelated_assignment_edit_preserves_exact_large_seed_and_unknown_fields() {
    let c = connection();
    let seed = 9007199254740993u64;
    let a = json!({
        "wallpaperId": "x",
        "tagId": "t",
        "generationMetadata": {"seed": seed},
        "pageNumber": null,
        "future": {"nullable": null},
    });
    let _file = import_file(
        &c,
        &legacy(vec![media("x")], vec![tag("t")], vec![a.clone()]),
    );
    let mut js = snapshot(&c).unwrap()["tagAssignments"][0].clone();
    js["generationMetadata"]["seed"] = json!(9007199254740992u64);
    let mut edited = js.clone();
    edited["pageNumber"] = json!(72);
    apply(&c, &[change("assignment", Some(js), Some(edited))], &[]).unwrap();
    let saved = snapshot(&c).unwrap()["tagAssignments"][0].clone();
    assert_eq!(saved["generationMetadata"]["seed"], seed);
    assert_eq!(saved["future"], a["future"]);
}

#[test]
fn manual_sensitive_tag_can_be_cleared_and_deleted_without_stale_string_effects() {
    let c = connection();
    let _file = import_file(
        &c,
        &legacy(
            vec![media("x")],
            vec![tag("t")],
            vec![json!({"wallpaperId":"x","tagId":"t"})],
        ),
    );
    db::complete_review(&c, "x").unwrap();
    let original = snapshot(&c).unwrap()["tags"][0].clone();
    let mut sensitive = original.clone();
    sensitive["isSensitive"] = json!(true);
    apply(
        &c,
        &[change(
            "tag",
            Some(original.clone()),
            Some(sensitive.clone()),
        )],
        &[],
    )
    .unwrap();
    assert!(policy::check(&c, "x", &RuntimePolicy::default(), true).is_err());
    apply(
        &c,
        &[change("tag", Some(sensitive), Some(original.clone()))],
        &[],
    )
    .unwrap();
    assert!(policy::check(&c, "x", &RuntimePolicy::default(), true).is_ok());
    apply(&c, &[change("tag", Some(original), None)], &[]).unwrap();
    assert!(snapshot(&c).unwrap()["tagAssignments"]
        .as_array()
        .unwrap()
        .is_empty());
}

#[test]
fn tag_delete_with_favorite_edit_does_not_recreate_assignment() {
    let c = connection();
    let _file = import_file(
        &c,
        &legacy(
            vec![media("x")],
            vec![tag("t")],
            vec![json!({"wallpaperId":"x","tagId":"t"})],
        ),
    );
    let before = row(&c, "x");
    let mut after = before.clone();
    after["isFavorite"] = json!(false);
    let tag = snapshot(&c).unwrap()["tags"][0].clone();
    apply(
        &c,
        &[
            change("tag", Some(tag), None),
            change("wallpaper", Some(before), Some(after)),
        ],
        &[],
    )
    .unwrap();
    assert!(row(&c, "x")["tags"].as_array().unwrap().is_empty());
    assert!(snapshot(&c).unwrap()["tags"].as_array().unwrap().is_empty());
}

#[test]
fn legacy_sensitivity_names_keep_trim_semantics_and_missing_metadata_is_null() {
    let c = connection();
    let mut w = media("x");
    w["tags"] = json!([" NSFW "]);
    let _file = import_file(
        &c,
        &legacy(
            vec![w],
            vec![tag("t")],
            vec![json!({"wallpaperId":"x","tagId":"t"})],
        ),
    );
    db::complete_review(&c, "x").unwrap();
    assert!(policy::check(&c, "x", &RuntimePolicy::default(), false).is_err());
    let result = snapshot(&c).unwrap();
    let a = result["tagAssignments"]
        .as_array()
        .unwrap()
        .iter()
        .find(|a| a["tagId"] == "t")
        .unwrap();
    assert_eq!(a.get("isAiGenerated"), Some(&Value::Null));
    assert_eq!(a.get("subDistributionType"), Some(&Value::Null));
}

#[test]
fn missing_optional_tag_fields_project_as_null_not_false() {
    let c = connection();
    let _file = import_file(
        &c,
        &legacy(
            vec![],
            vec![json!({"id":"p","name":"Studio North","category":{"type":"artist"}})],
            vec![],
        ),
    );
    let snapshot = snapshot(&c).unwrap();
    let t = &snapshot["tags"][0];
    for key in ["customDescription", "thumbnailPath", "isSensitive"] {
        assert_eq!(t.get(key), Some(&Value::Null));
    }
    for key in ["originPlatform", "profileUrl"] {
        assert_eq!(t["category"].get(key), Some(&Value::Null));
    }
}
