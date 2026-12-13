use super::*;

fn rule(enabled: bool, start: u32, end: u32) -> AutomationRule {
    AutomationRule {
        id: "test".into(),
        enabled,
        trigger: TriggerType::TimeRange {
            start_hour: start,
            end_hour: end,
        },
        action: ActionType::SetTags {
            included: vec![],
            excluded: vec![],
        },
    }
}

#[test]
fn empty_disabled_invalid_and_unmatched_rules_never_authorize_rotation() {
    let ctx = SystemContext {
        current_hour: 12,
        minute_of_day: 720,
        running_processes: vec![],
    };
    for rules in [
        vec![],
        vec![rule(false, 0, 23)],
        vec![rule(true, 25, 26)],
        vec![rule(true, 20, 23)],
        vec![rule(true, 0, 23), rule(true, 0, 99)],
    ] {
        assert!(!has_matching_rules(&rules, &ctx));
    }
    assert!(has_matching_rules(&[rule(true, 0, 23)], &ctx));
}

#[test]
fn missing_corrupt_and_unreadable_rules_fail_closed() {
    let mut files = crate::temporary::TempFiles::default();
    let path = files
        .reserve(&std::env::temp_dir(), "swm_rules_test", "json")
        .unwrap()
        .to_path_buf();
    std::fs::remove_file(&path).unwrap();
    assert!(load_rules_path(&path).unwrap().is_empty());
    std::fs::write(&path, b"invalid").unwrap();
    assert!(load_rules_path(&path).is_err());
    assert!(load_rules_path(&std::env::temp_dir()).is_err());
    std::fs::write(
        &path,
        serde_json::to_vec(&vec![rule(false, 0, 23)]).unwrap(),
    )
    .unwrap();
    assert!(!load_rules_path(&path).unwrap()[0].enabled);
}

#[test]
fn scheduled_rules_are_local_minute_specific_and_reject_zero() {
    let mut c = SystemContext {
        current_hour: 12,
        minute_of_day: 720,
        running_processes: vec![],
    };
    let mut r = rule(true, 0, 23);
    for trigger in [
        TriggerType::Daily { minute: 720 },
        TriggerType::Interval { minutes: 15 },
    ] {
        r.trigger = trigger;
        c.minute_of_day = 720;
        assert!(r.evaluate(&c));
        c.minute_of_day = 721;
        assert!(!r.evaluate(&c));
    }
    r.trigger = TriggerType::Interval { minutes: 0 };
    assert!(!has_matching_rules(&[r], &c));
}
