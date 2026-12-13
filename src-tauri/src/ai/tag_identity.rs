//! WD14 tag IDs use the first 16 hex digits of a namespaced SHA-256 digest.
//! The digest covers the entire trimmed, lowercased label, including punctuation.
//! A short ASCII slug makes the ID readable when the label has one.
//!
//! Older rows use only the full slug. Reuse those IDs when the stored name
//! matches the label after trimming and lowercasing.

use rusqlite::{Connection, OptionalExtension};
use sha2::{Digest, Sha256};

/// Reserved for the rating classifier. Descriptive labels get separate IDs.
pub const SENSITIVE_SENTINEL_ID: &str = "tag-wd14-sensitive";

const NAMESPACE: &[u8] = b"swm.wd14-tag.v1\0";
const PREFIX: &str = "tag-wd14-";
const DIGEST_HEX_LEN: usize = 16;
const MAX_SLUG_LEN: usize = 48;

fn canonical_key(label: &str) -> String {
    label.trim().to_lowercase()
}

/// Collapse runs of non-ASCII or non-alphanumeric characters into separators.
fn full_slug(text: &str) -> String {
    let mut out = String::new();
    for c in text.chars() {
        if c.is_ascii_alphanumeric() {
            out.push(c.to_ascii_lowercase());
        } else if !out.is_empty() && !out.ends_with('-') {
            out.push('-');
        }
    }
    out.trim_end_matches('-').to_string()
}

/// Legacy IDs use ASCII lowercasing only and keep the entire slug.
pub fn legacy_tag_id(label: &str) -> String {
    format!("{PREFIX}{}", full_slug(label.trim()))
}

fn display_slug(key: &str) -> String {
    let mut slug = full_slug(key);
    slug.truncate(MAX_SLUG_LEN);
    slug.trim_end_matches('-').to_string()
}

pub fn wd14_tag_id(label: &str) -> String {
    let key = canonical_key(label);
    let mut hasher = Sha256::new();
    hasher.update(NAMESPACE);
    hasher.update(key.as_bytes());
    let hex: String = hasher
        .finalize()
        .iter()
        .take(DIGEST_HEX_LEN / 2)
        .map(|b| format!("{b:02x}"))
        .collect();
    let slug = display_slug(&key);
    if slug.is_empty() {
        format!("{PREFIX}{hex}")
    } else {
        format!("{PREFIX}{slug}-{hex}")
    }
}

fn stored_name(conn: &Connection, id: &str) -> Result<Option<String>, String> {
    conn.query_row("SELECT name FROM tags WHERE id = ?1", [id], |r| r.get(0))
        .optional()
        .map_err(|e| e.to_string())
}

/// Prefer a matching legacy row. Reject a digest ID owned by a different label.
pub fn resolve_wd14_tag_id(conn: &Connection, label: &str) -> Result<String, String> {
    let key = canonical_key(label);
    let same = |stored: Option<String>| stored.map(|n| canonical_key(&n) == key);
    let legacy = legacy_tag_id(label);
    if legacy != SENSITIVE_SENTINEL_ID && same(stored_name(conn, &legacy)?) == Some(true) {
        return Ok(legacy);
    }
    let id = wd14_tag_id(label);
    match same(stored_name(conn, &id)?) {
        Some(false) => Err(format!(
            "WD14 tag id {id} is already used by a different tag; refusing to merge \"{label}\" into it"
        )),
        _ => Ok(id),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::commands::{persist_ai_inference, AiInferencePayload, AiTagInput};
    use crate::db;

    fn conn() -> Connection {
        let c = Connection::open_in_memory().unwrap();
        db::init_db(&c).unwrap();
        for id in ["w1", "w2"] {
            c.execute(
                "INSERT INTO wallpapers(id,path,filename,hash) VALUES(?1,'p','f',?1)",
                [id],
            )
            .unwrap();
        }
        c
    }

    fn accept(c: &Connection, wallpaper: &str, labels: &[&str], sensitive: bool) {
        let tags = labels
            .iter()
            .map(|n| AiTagInput {
                name: (*n).into(),
                kind: Some("general".into()),
            })
            .collect();
        persist_ai_inference(
            c,
            AiInferencePayload {
                wallpaper_id: wallpaper.into(),
                tags,
                is_sensitive: sensitive,
            },
        )
        .unwrap();
    }

    fn legacy_row(c: &Connection, label: &str) {
        db::upsert_tag(
            c,
            &db::Tag {
                id: legacy_tag_id(label),
                name: label.into(),
                category: "descriptory".into(),
                is_sensitive: false,
            },
        )
        .unwrap();
    }

    fn assigned(c: &Connection, wallpaper: &str) -> Vec<(String, String)> {
        let mut s = c
            .prepare(
                "SELECT t.id, t.name FROM tag_assignments a JOIN tags t ON t.id=a.tag_id
                 WHERE a.wallpaper_id=?1 ORDER BY t.name",
            )
            .unwrap();
        s.query_map([wallpaper], |r| Ok((r.get(0)?, r.get(1)?)))
            .unwrap()
            .collect::<Result<_, _>>()
            .unwrap()
    }

    fn tag_count(c: &Connection) -> i64 {
        c.query_row("SELECT count(*) FROM tags", [], |r| r.get(0))
            .unwrap()
    }

    #[test]
    fn known_colliding_labels_get_distinct_ids() {
        assert_eq!(legacy_tag_id(";q"), legacy_tag_id(":q"));
        assert_ne!(wd14_tag_id(";q"), wd14_tag_id(":q"));
    }

    #[test]
    fn empty_and_identical_slug_labels_stay_distinct() {
        let labels = [
            "^_^", "?", "...", ">_<", "0_0", "o_o", ":d", ";d", ";q", ":q",
        ];
        for l in &labels[..4] {
            assert_eq!(legacy_tag_id(l), "tag-wd14-", "{l}");
        }
        let ids: std::collections::HashSet<_> = labels.iter().map(|l| wd14_tag_id(l)).collect();
        assert_eq!(ids.len(), labels.len());
        assert!(ids.iter().all(|i| i.starts_with("tag-wd14-")));
    }

    #[test]
    fn identity_is_deterministic_and_case_insensitive() {
        assert_eq!(wd14_tag_id("blue_hair"), wd14_tag_id("blue_hair"));
        assert_eq!(wd14_tag_id("blue_hair"), wd14_tag_id("Blue_Hair"));
        assert_eq!(wd14_tag_id("Blue Hair"), wd14_tag_id("  blue hair "));
        assert_ne!(wd14_tag_id("blue_hair"), wd14_tag_id("blue hair"));
        assert_ne!(wd14_tag_id("blue_hair"), SENSITIVE_SENTINEL_ID);
        assert!(wd14_tag_id("blue_hair").starts_with("tag-wd14-blue-hair-"));
    }

    #[test]
    fn case_folding_does_not_merge_punctuation_distinct_labels() {
        for (a, b) in [(";Q", ":q"), (";q", ":Q"), ("^_^", "?"), ("XD", "X_D")] {
            assert_ne!(wd14_tag_id(a), wd14_tag_id(b), "{a} vs {b}");
        }
        assert_eq!(wd14_tag_id(";Q"), wd14_tag_id(";q"));
    }

    #[test]
    fn free_text_capitalization_variants_resolve_to_one_tag() {
        let c = conn();
        accept(&c, "w1", &["Blue Hair"], false);
        accept(&c, "w2", &["blue hair"], false);
        accept(&c, "w1", &["BLUE HAIR", "blue hair", "Blue Hair"], false);
        accept(&c, "w2", &["Blue Hair"], false);
        assert_eq!(tag_count(&c), 1);
        let w1 = assigned(&c, "w1");
        assert_eq!(w1.len(), 1);
        assert_eq!(w1, assigned(&c, "w2"));
        // Stored spelling is whichever was written first.
        assert_eq!(w1[0].1, "Blue Hair");
        assert_eq!(w1[0].0, wd14_tag_id("blue hair"));
    }

    #[test]
    fn free_text_variants_in_one_payload_and_punctuation_stay_correct() {
        let c = conn();
        accept(
            &c,
            "w1",
            &["Blue Hair", "blue hair", ";Q", ":q", "Blue_Hair"],
            false,
        );
        // blue hair (1) + ;q (1) + :q (1) + blue_hair (1)
        assert_eq!(tag_count(&c), 4);
        assert_eq!(assigned(&c, "w1").len(), 4);
    }

    #[test]
    fn legacy_row_is_reused_for_any_capitalization() {
        let c = conn();
        legacy_row(&c, "blue hair");
        accept(&c, "w1", &["Blue Hair"], false);
        accept(&c, "w2", &["blue hair"], false);
        assert_eq!(tag_count(&c), 1);
        assert_eq!(assigned(&c, "w1")[0].0, "tag-wd14-blue-hair");
        assert_eq!(assigned(&c, "w2")[0].0, "tag-wd14-blue-hair");
    }

    // Each legacy slug extends past the display limit for digest IDs.
    const LONG_LEGACY: [(&str, &str); 5] = [
        (
            "alpine_lake_(snow_capped_peaks)_(reflections_at_sunrise)",
            "tag-wd14-alpine-lake-snow-capped-peaks-reflections-at-sunrise",
        ),
        (
            "red_sandstone_arch_(desert_canyon)_(late_afternoon_light)",
            "tag-wd14-red-sandstone-arch-desert-canyon-late-afternoon-light",
        ),
        (
            "wildflower_meadow_(coastal_bluffs)_(early_summer_morning)",
            "tag-wd14-wildflower-meadow-coastal-bluffs-early-summer-morning",
        ),
        (
            "heron's_point_(lighthouse_above_the_rocky_shore)_(low_tide)",
            "tag-wd14-heron-s-point-lighthouse-above-the-rocky-shore-low-tide",
        ),
        (
            "heron's_point_(lighthouse_above_the_rocky_shore)_(high_tide)",
            "tag-wd14-heron-s-point-lighthouse-above-the-rocky-shore-high-tide",
        ),
    ];

    #[test]
    fn legacy_ids_reproduce_history_without_a_length_cap() {
        for (label, id) in LONG_LEGACY {
            assert!(id.len() > "tag-wd14-".len() + MAX_SLUG_LEN, "{label}");
            assert_eq!(legacy_tag_id(label), id, "{label}");
            let new = wd14_tag_id(label);
            assert_ne!(new, id);
            assert!(new.len() <= "tag-wd14-".len() + MAX_SLUG_LEN + 1 + DIGEST_HEX_LEN);
        }
        assert_eq!(
            legacy_tag_id("heron's_point_(lighthouse_above_the_rocky_shore)_(low_tide)"),
            "tag-wd14-heron-s-point-lighthouse-above-the-rocky-shore-low-tide"
        );
        // Legacy slugs treat the Kelvin sign as a separator even though it lowercases to k.
        assert_eq!(legacy_tag_id("\u{212A}x"), "tag-wd14-x");
        assert_eq!(legacy_tag_id("^_^"), "tag-wd14-");
    }

    #[test]
    fn long_legacy_rows_are_reused_through_persistence() {
        for (n, (label, historic)) in LONG_LEGACY.iter().enumerate() {
            let c = conn();
            db::upsert_tag(
                &c,
                &db::Tag {
                    id: (*historic).into(),
                    name: (*label).into(),
                    category: "fictionalCharacter".into(),
                    is_sensitive: false,
                },
            )
            .unwrap();
            db::insert_assignment(&c, "w2", historic).unwrap();
            accept(&c, "w1", &[label], false);
            accept(&c, "w1", &[label], false);
            assert_eq!(tag_count(&c), 1, "{n}: no digest duplicate");
            assert_eq!(
                assigned(&c, "w1"),
                [((*historic).to_string(), (*label).to_string())]
            );
            assert_eq!(assigned(&c, "w2"), assigned(&c, "w1"));
        }
    }

    #[test]
    fn failed_payload_rolls_back_every_write() {
        let c = conn();
        let digest_id = wd14_tag_id(":q");
        db::upsert_tag(
            &c,
            &db::Tag {
                id: digest_id.clone(),
                name: "impostor".into(),
                category: "descriptory".into(),
                is_sensitive: false,
            },
        )
        .unwrap();
        let tag = |n: &str| AiTagInput {
            name: n.into(),
            kind: Some("general".into()),
        };
        let result = persist_ai_inference(
            &c,
            AiInferencePayload {
                wallpaper_id: "w1".into(),
                tags: vec![tag("blue_hair"), tag(":q")],
                is_sensitive: true,
            },
        );
        assert!(result.is_err());
        assert_eq!(tag_count(&c), 1, "blue_hair/sentinel must not survive");
        assert!(assigned(&c, "w1").is_empty());
        let (name, category, sensitive): (String, String, bool) = c
            .query_row(
                "SELECT name, category, is_sensitive FROM tags WHERE id=?1",
                [&digest_id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )
            .unwrap();
        assert_eq!(
            (name.as_str(), category.as_str(), sensitive),
            ("impostor", "descriptory", false)
        );
    }

    #[test]
    fn long_labels_keep_a_bounded_id() {
        let long = "a_".repeat(500);
        assert!(wd14_tag_id(&long).len() < 100);
        assert_ne!(wd14_tag_id(&long), wd14_tag_id(&format!("{long}b")));
    }

    #[test]
    fn colliding_labels_attach_to_their_own_tags_and_reaccept_is_idempotent() {
        let c = conn();
        legacy_row(&c, ";q");
        accept(&c, "w1", &[";q"], false);
        accept(&c, "w2", &[":q"], false);

        assert_eq!(assigned(&c, "w1"), [("tag-wd14-q".into(), ";q".into())]);
        let w2 = assigned(&c, "w2");
        assert_eq!(w2, [(wd14_tag_id(":q"), ":q".into())]);
        assert_eq!(tag_count(&c), 2);

        accept(&c, "w1", &[";q"], false);
        accept(&c, "w2", &[":q"], false);
        assert_eq!(assigned(&c, "w1").len(), 1);
        assert_eq!(assigned(&c, "w2"), w2);
        assert_eq!(tag_count(&c), 2);
    }

    #[test]
    fn matching_legacy_tag_is_reused_not_duplicated() {
        let c = conn();
        legacy_row(&c, "blue_hair");
        accept(&c, "w1", &["blue_hair"], false);
        accept(&c, "w2", &["blue_hair"], false);
        assert_eq!(tag_count(&c), 1);
        assert_eq!(assigned(&c, "w2")[0].0, "tag-wd14-blue-hair");
    }

    #[test]
    fn occupied_legacy_id_cannot_hijack_a_different_label() {
        let c = conn();
        legacy_row(&c, "blue hair");
        accept(&c, "w1", &["blue_hair"], false);
        assert_eq!(tag_count(&c), 2);
        assert_eq!(
            assigned(&c, "w1"),
            [(wd14_tag_id("blue_hair"), "blue_hair".into())]
        );
        let name: String = c
            .query_row(
                "SELECT name FROM tags WHERE id='tag-wd14-blue-hair'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(name, "blue hair");
    }

    #[test]
    fn new_labels_in_one_batch_do_not_merge() {
        let c = conn();
        accept(&c, "w1", &["^_^", "?", "...", ";q", ":q"], false);
        assert_eq!(assigned(&c, "w1").len(), 5);
        assert_eq!(tag_count(&c), 5);
    }

    #[test]
    fn digest_collision_fails_safely() {
        let c = conn();
        db::upsert_tag(
            &c,
            &db::Tag {
                id: wd14_tag_id(":q"),
                name: "impostor".into(),
                category: "descriptory".into(),
                is_sensitive: false,
            },
        )
        .unwrap();
        assert!(resolve_wd14_tag_id(&c, ":q").is_err());
        assert_eq!(tag_count(&c), 1);
    }

    #[test]
    fn sensitive_sentinel_is_untouched_by_label_path() {
        let c = conn();
        accept(&c, "w1", &["sensitive", "blue_hair"], true);
        let sentinel: (String, bool) = c
            .query_row(
                "SELECT name, is_sensitive FROM tags WHERE id='tag-wd14-sensitive'",
                [],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .unwrap();
        assert_eq!(sentinel, ("sensitive".into(), true));
        // The label "sensitive" got its own non-sentinel row.
        assert!(assigned(&c, "w1")
            .iter()
            .any(|(id, n)| n == "sensitive" && id != SENSITIVE_SENTINEL_ID));
        assert!(db::has_sensitive_tags(&c, "w1").unwrap());

        // Without the flag the sentinel is not assigned.
        accept(&c, "w2", &["blue_hair"], false);
        assert!(!db::has_sensitive_tags(&c, "w2").unwrap());
    }
}
