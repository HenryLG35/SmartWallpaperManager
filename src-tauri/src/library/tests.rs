use super::*;
use crate::{db, runtime_policy::RuntimePolicy, wallpaper::policy};

fn media(id: &str) -> Value {
    json!({
        "id": id,
        "title": "Legacy title",
        "mainImageUrl": format!("C:/legacy/{id}.jpg"),
        "resolution": "100x200",
        "fileSize": "1 MB",
        "aspectRatio": "1:2",
        "dateAdded": "2025-01-01",
        "isFavorite": true,
        "tags": [],
        "variants": [],
        "rating": 4,
        "needsReview": false,
        "extraFutureField": {"keep": null},
    })
}

fn tag(id: &str) -> Value {
    json!({
        "id": id,
        "name": id,
        "category": {"type": "descriptory"},
        "customDescription": null,
        "thumbnailPath": null,
        "isSensitive": false,
    })
}

fn legacy(w: Vec<Value>, t: Vec<Value>, a: Vec<Value>) -> Value {
    json!({"version":1,"wallpapers":w,"tags":t,"tagAssignments":a})
}

fn sql(conn: &Connection, id: &str, eligible: bool) {
    conn.execute(
        "INSERT INTO wallpapers(id,path,filename,hash,width,height,is_portrait,rotation_eligible) \
         VALUES(?1,'C:/encrypted.jpg','original.jpg','hash',100,200,1,?2)",
        (id, eligible),
    )
    .unwrap();
}

fn connection() -> Connection {
    let c = Connection::open_in_memory().unwrap();
    db::init_db(&c).unwrap();
    c
}

fn import_file(c: &Connection, v: &Value) -> crate::temporary::TempFiles {
    let mut files = crate::temporary::TempFiles::default();
    let path = files
        .reserve(&std::env::temp_dir(), "swm_migration_test", "json")
        .unwrap()
        .to_owned();
    std::fs::write(&path, v.to_string()).unwrap();
    migrate_legacy(c, &path).unwrap();
    files
}

fn change(entity: &str, before: Option<Value>, after: Option<Value>) -> Change {
    let v = after.as_ref().or(before.as_ref()).unwrap();
    Change {
        entity: entity.into(),
        id: v[if entity == "assignment" {
            "wallpaperId"
        } else {
            "id"
        }]
        .as_str()
        .unwrap()
        .into(),
        tag_id: v["tagId"].as_str().map(str::to_owned),
        before,
        after,
        patch: false,
    }
}

fn row(c: &Connection, id: &str) -> Value {
    snapshot(c).unwrap()["wallpapers"]
        .as_array()
        .unwrap()
        .iter()
        .find(|v| v["id"] == id)
        .unwrap()
        .clone()
}

#[test]
fn union_preserves_sql_identity_eligibility_and_rich_legacy_metadata() {
    let c = connection();
    sql(&c, "sql", true);
    sql(&c, "both", true);
    let source = legacy(vec![media("json"), media("both")], vec![], vec![]);
    let _file = import_file(&c, &source);
    assert_eq!(
        snapshot(&c).unwrap()["wallpapers"]
            .as_array()
            .unwrap()
            .len(),
        3
    );
    for id in ["sql", "both"] {
        let r = db::find_wallpaper_by_id(&c, id).unwrap().unwrap();
        assert!(r.rotation_eligible);
        assert_eq!(r.path, "C:/encrypted.jpg");
        assert_eq!(r.hash, "hash");
        assert_eq!(r.width, Some(100));
    }
    assert!(
        !db::find_wallpaper_by_id(&c, "json")
            .unwrap()
            .unwrap()
            .rotation_eligible
    );
    assert_eq!(row(&c, "both")["rating"], 4);
    assert_eq!(row(&c, "both")["title"], "Legacy title");
    let hash: Option<String> = c
        .query_row("SELECT hash FROM wallpapers WHERE id='json'", [], |r| {
            r.get(0)
        })
        .unwrap();
    assert!(hash.is_none());
    assert_eq!(row(&c, "json")["extraFutureField"], json!({"keep":null}));
    let archive: String = c
        .query_row(
            "SELECT payload FROM migration_sources WHERE source='legacy-index'",
            [],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(serde_json::from_str::<Value>(&archive).unwrap(), source);
}

#[test]
fn categories_and_nulls_round_trip() {
    let c = connection();
    let categories = [
        json!({"type":"artist","originPlatform":"site","profileUrl":null}),
        json!({"type":"fictionalCharacter","franchise":"story","company":null}),
        json!({"type":"descriptory"}),
    ];
    let tags: Vec<_> = categories
        .iter()
        .enumerate()
        .map(|(i, cat)| {
            let mut t = tag(&format!("t{i}"));
            t["category"] = cat.clone();
            t
        })
        .collect();
    let _file = import_file(&c, &legacy(vec![], tags.clone(), vec![]));
    assert_eq!(snapshot(&c).unwrap()["tags"], json!(tags));
    for t in snapshot(&c).unwrap()["tags"].as_array().unwrap() {
        let parsed: crate::sync::TagDefinition = serde_json::from_value(t.clone()).unwrap();
        assert_eq!(
            serde_json::to_value(parsed).unwrap()["category"]["type"],
            t["category"]["type"]
        );
    }
}

#[test]
fn full_assignment_round_trip_and_sql_manual_ai_share_tables() {
    let c = connection();
    let a = json!({
        "wallpaperId": "x",
        "tagId": "scenery",
        "isAiGenerated": true,
        "isOfficialMedia": null,
        "subDistributionType": "manga",
        "sourceChapter": "ch2",
        "pageNumber": 3,
        "generationMetadata": {
            "positivePrompt": "p",
            "negativePrompt": "n",
            "baseModel": "m",
            "seed": 123,
            "loras": ["adapter"],
        },
        "future": null,
    });
    let _file = import_file(
        &c,
        &legacy(vec![media("x")], vec![tag("scenery")], vec![a.clone()]),
    );
    assert_eq!(snapshot(&c).unwrap()["tagAssignments"][0], a);
    db::upsert_tag(
        &c,
        &db::Tag {
            id: "scenery".into(),
            name: "AI name".into(),
            category: "descriptory".into(),
            is_sensitive: false,
        },
    )
    .unwrap();
    db::insert_assignment(&c, "x", "scenery").unwrap();
    assert_eq!(snapshot(&c).unwrap()["tagAssignments"][0], a);
    assert_eq!(snapshot(&c).unwrap()["tags"][0]["name"], "scenery");
}

#[test]
fn lifecycle_restart_review_safety_delete_and_unchanged_legacy() {
    let mut files = crate::temporary::TempFiles::default();
    let dbpath = files
        .reserve(&std::env::temp_dir(), "swm_restart", "sqlite")
        .unwrap()
        .to_owned();
    let c = Connection::open(&dbpath).unwrap();
    db::init_db(&c).unwrap();
    let original = legacy(vec![media("x")], vec![tag("manual")], vec![]);
    let legacy_file = import_file(&c, &original);
    let path = &legacy_file.paths()[0];
    let original_bytes = std::fs::read(path).unwrap();
    let before = row(&c, "x");
    let mut reviewed = before.clone();
    reviewed["rating"] = json!(5);
    reviewed["needsReview"] = json!(false);
    let assignment = json!({
        "wallpaperId": "x",
        "tagId": "manual",
        "isAiGenerated": null,
        "isOfficialMedia": null,
        "subDistributionType": null,
    });
    apply(
        &c,
        &[
            change("wallpaper", Some(before), Some(reviewed)),
            change("assignment", None, Some(assignment)),
        ],
        &["x".into()],
    )
    .unwrap();
    drop(c);
    let c = Connection::open(&dbpath).unwrap();
    db::init_db(&c).unwrap();
    migrate_legacy(&c, path).unwrap();
    assert_eq!(row(&c, "x")["rating"], 5);
    assert!(policy::check(&c, "x", &RuntimePolicy::default(), false).is_ok());
    let t = snapshot(&c).unwrap()["tags"][0].clone();
    let mut sensitive = t.clone();
    sensitive["isSensitive"] = json!(true);
    apply(&c, &[change("tag", Some(t), Some(sensitive))], &[]).unwrap();
    assert!(policy::check(&c, "x", &RuntimePolicy::default(), false).is_err());
    apply(&c, &[change("wallpaper", Some(row(&c, "x")), None)], &[]).unwrap();
    drop(c);
    let c = Connection::open(&dbpath).unwrap();
    db::init_db(&c).unwrap();
    migrate_legacy(&c, path).unwrap();
    migration::import(&c, &original).unwrap();
    assert!(db::find_wallpaper_by_id(&c, "x").unwrap().is_none());
    assert!(snapshot(&c).unwrap()["wallpapers"]
        .as_array()
        .unwrap()
        .is_empty());
    assert_eq!(std::fs::read(path).unwrap(), original_bytes);
}

#[test]
fn invalid_and_interrupted_import_roll_back_without_marking_success() {
    let c = connection();
    sql(&c, "kept", true);
    let mut files = crate::temporary::TempFiles::default();
    let p = files
        .reserve(&std::env::temp_dir(), "swm_failure", "json")
        .unwrap()
        .to_owned();
    std::fs::write(&p, "{broken").unwrap();
    assert!(migrate_legacy(&c, &p).is_err());
    let source = legacy(vec![media("new")], vec![tag("fail")], vec![]);
    std::fs::write(&p, source.to_string()).unwrap();
    c.execute_batch("CREATE TRIGGER interrupt BEFORE INSERT ON tags BEGIN SELECT RAISE(ABORT,'injected disk failure'); END;").unwrap();
    assert!(migrate_legacy(&c, &p).is_err());
    assert!(db::find_wallpaper_by_id(&c, "new").unwrap().is_none());
    assert_eq!(
        c.query_row("SELECT count(*) FROM library_migrations", [], |r| r
            .get::<_, i64>(0))
            .unwrap(),
        0
    );
    assert_eq!(
        c.query_row("SELECT count(*) FROM migration_sources", [], |r| r
            .get::<_, i64>(0))
            .unwrap(),
        0
    );
    c.execute_batch("DROP TRIGGER interrupt").unwrap();
    migrate_legacy(&c, &p).unwrap();
    migrate_legacy(&c, &p).unwrap();
    assert_eq!(
        snapshot(&c).unwrap()["wallpapers"]
            .as_array()
            .unwrap()
            .len(),
        2
    );
    std::fs::write(&p, "corrupt after migration").unwrap();
    migrate_legacy(&c, &p).unwrap();
}

#[test]
fn stale_edit_and_failed_review_are_atomic() {
    let c = connection();
    let _file = import_file(&c, &legacy(vec![media("x")], vec![], vec![]));
    let before = row(&c, "x");
    let mut after = before.clone();
    after["rating"] = json!(2);
    let edit = change("wallpaper", Some(before.clone()), Some(after.clone()));
    assert!(apply(&c, &[edit], &["x".into()]).is_err());
    assert_eq!(row(&c, "x"), before);
    apply(
        &c,
        &[change(
            "wallpaper",
            Some(before.clone()),
            Some(after.clone()),
        )],
        &[],
    )
    .unwrap();
    assert!(apply(&c, &[change("wallpaper", Some(before), Some(after))], &[]).is_err());
}

#[test]
fn legacy_string_tags_are_assignments_and_removal_clears_policy() {
    let c = connection();
    let mut w = media("x");
    w["tags"] = json!(["sensitive"]);
    let _file = import_file(&c, &legacy(vec![w], vec![], vec![]));
    db::complete_review(&c, "x").unwrap();
    assert!(policy::check(&c, "x", &RuntimePolicy::default(), false).is_err());
    let a = snapshot(&c).unwrap()["tagAssignments"][0].clone();
    apply(&c, &[change("assignment", Some(a), None)], &[]).unwrap();
    assert!(row(&c, "x")["tags"].as_array().unwrap().is_empty());
    assert!(policy::check(&c, "x", &RuntimePolicy::default(), false).is_ok());
}

#[path = "mutation_tests.rs"]
mod mutation_tests;

#[path = "acceptance_tests.rs"]
mod acceptance_tests;

#[test]
fn metadata_cannot_register_unmanaged_files() {
    let c = connection();
    let result = apply(
        &c,
        &[change("wallpaper", None, Some(media("unmanaged")))],
        &[],
    );
    assert!(result.is_err());
    assert!(db::get_all_wallpapers(&c).unwrap().is_empty());
}
