use super::*;

#[test]
fn legacy_migration_preserves_records_and_requires_explicit_approval() {
    let conn = Connection::open_in_memory().unwrap();
    conn.execute_batch(
        "CREATE TABLE wallpapers (
        id TEXT PRIMARY KEY, path TEXT NOT NULL, filename TEXT NOT NULL, hash TEXT NOT NULL,
        rating INTEGER, is_ai_generated INTEGER NOT NULL DEFAULT 0);
        INSERT INTO wallpapers VALUES ('old', '/existing/file.jpg', 'file.jpg', 'hash', 5, 1);",
    )
    .unwrap();
    init_db(&conn).unwrap();
    let rows = get_all_wallpapers(&conn).unwrap();
    assert_eq!(rows.len(), 1);
    assert_eq!(rows[0].path, "/existing/file.jpg");
    assert_eq!(rows[0].rating, Some(5));
    assert!(rows[0].is_ai_generated);
    assert!(!rows[0].rotation_eligible);
    for orientation in [None, Some(true), Some(false)] {
        assert!(get_random_wallpaper(&conn, &[], &[], orientation)
            .unwrap()
            .is_none());
    }
    complete_review(&conn, "old").unwrap();
    init_db(&conn).unwrap(); // Restart must not revoke deliberate approval.
    assert!(
        find_wallpaper_by_id(&conn, "old")
            .unwrap()
            .unwrap()
            .rotation_eligible
    );
    assert_eq!(
        get_random_wallpaper(&conn, &[], &[], None)
            .unwrap()
            .unwrap()
            .id,
        "old"
    );
}

#[test]
fn insert_never_trusts_caller_eligibility_and_unknown_paths_are_rejected() {
    let conn = Connection::open_in_memory().unwrap();
    init_db(&conn).unwrap();
    let row: Wallpaper = serde_json::from_value(serde_json::json!({
        "id":"new", "path":"/new.jpg", "filename":"new.jpg", "hash":"new", "rating":null,
        "isAiGenerated":false, "rotationEligible":true
    }))
    .unwrap();
    insert_wallpaper(&conn, &row).unwrap();
    assert!(
        !find_wallpaper_by_id(&conn, "new")
            .unwrap()
            .unwrap()
            .rotation_eligible
    );
    assert!(get_random_wallpaper(&conn, &[], &[], None)
        .unwrap()
        .is_none());
    assert!(find_wallpaper_by_path(&conn, "/not-registered.jpg")
        .unwrap()
        .is_none());
    assert!(find_wallpaper_by_path(&conn, "/new.jpg").unwrap().is_some());
    assert!(complete_review(&conn, "missing").is_err());
}
