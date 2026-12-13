//! Serialized automation rules consumed by the background daemon.
//!
//! The rule editor saves this JSON shape to
//! `{app_data_dir}/.rules.json` via `save_automation_rules`. Internally tagged
//! enums match the frontend payload (`type: "ProcessRunning"` / `"TimeRange"` /
//! `"SetTags"`).

use std::path::PathBuf;

use serde::{Deserialize, Serialize};
use tauri::Manager;

use super::sensors::{is_process_running, SystemContext};

pub const RULES_FILE_NAME: &str = ".rules.json";

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq, Eq)]
pub struct AutomationRule {
    pub id: String,
    #[serde(default = "enabled_by_default")]
    pub enabled: bool,
    pub trigger: TriggerType,
    pub action: ActionType,
}

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq, Eq)]
#[serde(tag = "type")]
pub enum TriggerType {
    Interval { minutes: u32 },
    Daily { minute: u32 },
    ProcessRunning { process_name: String },
    TimeRange { start_hour: u32, end_hour: u32 },
}

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq, Eq)]
#[serde(tag = "type")]
pub enum ActionType {
    SetTags {
        included: Vec<String>,
        excluded: Vec<String>,
    },
}

fn enabled_by_default() -> bool {
    true
}

pub fn has_matching_rules(rules: &[AutomationRule], ctx: &SystemContext) -> bool {
    rules.iter().all(|r| !r.enabled || r.is_valid()) && rules.iter().any(|r| r.evaluate(ctx))
}

impl AutomationRule {
    fn is_valid(&self) -> bool {
        !self.id.trim().is_empty()
            && match &self.trigger {
                TriggerType::Daily { minute } => *minute < 1440,
                TriggerType::Interval { minutes } => matches!(minutes, 5 | 15 | 30 | 60 | 120),
                TriggerType::ProcessRunning { process_name } => !process_name.trim().is_empty(),
                TriggerType::TimeRange {
                    start_hour,
                    end_hour,
                } => *start_hour < 24 && *end_hour < 24,
            }
    }
    /// True when this rule's trigger matches the current system snapshot.
    pub fn evaluate(&self, ctx: &SystemContext) -> bool {
        if !self.enabled || self.id.trim().is_empty() {
            return false;
        }
        match &self.trigger {
            TriggerType::Daily { minute } => *minute == ctx.minute_of_day,
            TriggerType::Interval { minutes } => {
                self.is_valid() && ctx.minute_of_day.is_multiple_of(*minutes)
            }
            TriggerType::ProcessRunning { process_name } => {
                !process_name.trim().is_empty() && is_process_running(ctx, process_name)
            }
            TriggerType::TimeRange {
                start_hour,
                end_hour,
            } => {
                *start_hour < 24
                    && *end_hour < 24
                    && hour_in_inclusive_range(ctx.current_hour, *start_hour, *end_hour)
            }
        }
    }
}

/// Inclusive hour window. `start > end` wraps midnight (e.g. 22 to 6).
pub fn hour_in_inclusive_range(hour: u32, start: u32, end: u32) -> bool {
    if start <= end {
        hour >= start && hour <= end
    } else {
        hour >= start || hour <= end
    }
}

/// Merge `SetTags` from every rule whose trigger currently matches.
/// Duplicate tags are dropped (case-insensitive). A tag listed in both
/// included and excluded is **excluded**.
pub fn collect_matching_tags(
    rules: &[AutomationRule],
    ctx: &SystemContext,
) -> (Vec<String>, Vec<String>) {
    let mut included: Vec<String> = Vec::new();
    let mut excluded: Vec<String> = Vec::new();

    for rule in rules {
        if !rule.evaluate(ctx) {
            continue;
        }
        let ActionType::SetTags {
            included: inc,
            excluded: exc,
        } = &rule.action;
        for tag in inc {
            push_unique_ci(&mut included, tag);
        }
        for tag in exc {
            push_unique_ci(&mut excluded, tag);
        }
    }

    included.retain(|t| !contains_ci(&excluded, t));
    (included, excluded)
}

fn push_unique_ci(dest: &mut Vec<String>, tag: &str) {
    let trimmed = tag.trim();
    if trimmed.is_empty() || contains_ci(dest, trimmed) {
        return;
    }
    dest.push(trimmed.to_string());
}

fn contains_ci(haystack: &[String], needle: &str) -> bool {
    haystack
        .iter()
        .any(|t| t.eq_ignore_ascii_case(needle.trim()))
}

pub fn rules_path(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_data_dir().map_err(crate::library::err)?;
    Ok(dir.join(RULES_FILE_NAME))
}

/// A missing rules file means no rules. Invalid JSON stops rotation.
pub fn load_rules(app: &tauri::AppHandle) -> Result<Vec<AutomationRule>, String> {
    load_rules_path(&rules_path(app)?)
}

pub(super) fn load_rules_path(path: &std::path::Path) -> Result<Vec<AutomationRule>, String> {
    match std::fs::metadata(path) {
        Ok(meta) if meta.is_file() => {}
        Ok(_) => {
            return Err(format!(
                "Automation configuration is not a file: {}",
                path.display()
            ))
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(e) => return Err(e.to_string()),
    }
    let bytes = std::fs::read(path).map_err(|e| e.to_string())?;
    serde_json::from_slice(&bytes).map_err(|e| format!("invalid {RULES_FILE_NAME}: {e}"))
}

pub fn save_rules(app: &tauri::AppHandle, rules: &[AutomationRule]) -> Result<(), String> {
    if rules.iter().any(|r| !r.is_valid()) {
        return Err("Invalid rotation rule".into());
    }
    let path = rules_path(app)?;
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let json = serde_json::to_string_pretty(rules).map_err(|e| e.to_string())?;
    crate::atomic_file::write(&path, json.as_bytes()).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ctx(hour: u32, processes: &[&str]) -> SystemContext {
        SystemContext {
            current_hour: hour,
            minute_of_day: hour * 60,
            running_processes: processes.iter().map(|s| s.to_string()).collect(),
        }
    }

    fn process_rule(id: &str, exe: &str, included: &[&str]) -> AutomationRule {
        AutomationRule {
            enabled: true,
            id: id.into(),
            trigger: TriggerType::ProcessRunning {
                process_name: exe.into(),
            },
            action: ActionType::SetTags {
                included: included.iter().map(|s| s.to_string()).collect(),
                excluded: vec![],
            },
        }
    }

    fn time_rule(id: &str, start: u32, end: u32, included: &[&str]) -> AutomationRule {
        AutomationRule {
            enabled: true,
            id: id.into(),
            trigger: TriggerType::TimeRange {
                start_hour: start,
                end_hour: end,
            },
            action: ActionType::SetTags {
                included: included.iter().map(|s| s.to_string()).collect(),
                excluded: vec![],
            },
        }
    }

    #[test]
    fn process_running_matches_substring() {
        let rule = process_rule("r1", "design studio.exe", &["anime"]);
        assert!(rule.evaluate(&ctx(14, &["browser.exe", "design studio.exe"])));
        assert!(!rule.evaluate(&ctx(14, &["browser.exe"])));
    }

    #[test]
    fn time_range_daytime_inclusive() {
        let rule = time_rule("r1", 9, 17, &["scenery"]);
        assert!(rule.evaluate(&ctx(9, &[])));
        assert!(rule.evaluate(&ctx(17, &[])));
        assert!(!rule.evaluate(&ctx(8, &[])));
        assert!(!rule.evaluate(&ctx(20, &[])));
    }

    #[test]
    fn time_range_wraps_midnight() {
        let rule = time_rule("r1", 22, 6, &["anime"]);
        assert!(rule.evaluate(&ctx(22, &[])));
        assert!(rule.evaluate(&ctx(23, &[])));
        assert!(rule.evaluate(&ctx(0, &[])));
        assert!(rule.evaluate(&ctx(6, &[])));
        assert!(!rule.evaluate(&ctx(12, &[])));
    }

    #[test]
    fn merge_matching_rules_and_excluded_wins() {
        let rules = vec![
            time_rule("day", 8, 18, &["scenery"]),
            AutomationRule {
                enabled: true,
                id: "game".into(),
                trigger: TriggerType::ProcessRunning {
                    process_name: "camera.exe".into(),
                },
                action: ActionType::SetTags {
                    included: vec!["anime".into()],
                    excluded: vec!["scenery".into()],
                },
            },
        ];
        let (inc, exc) = collect_matching_tags(&rules, &ctx(10, &["camera.exe"]));
        assert!(inc.iter().any(|t| t == "anime"));
        assert!(!inc.iter().any(|t| t == "scenery"));
        assert!(exc.iter().any(|t| t == "scenery"));
    }

    #[test]
    fn no_matching_rules_yields_empty_tags() {
        let rules = vec![time_rule("night", 20, 23, &["anime"])];
        let (inc, exc) = collect_matching_tags(&rules, &ctx(10, &[]));
        assert!(inc.is_empty());
        assert!(exc.is_empty());
    }

    #[test]
    fn json_roundtrip_internally_tagged() {
        let rule = process_rule("r1", "camera.exe", &["anime"]);
        let json = serde_json::to_string(&vec![rule.clone()]).unwrap();
        assert!(json.contains("\"ProcessRunning\""));
        assert!(json.contains("\"SetTags\""));
        let back: Vec<AutomationRule> = serde_json::from_str(&json).unwrap();
        assert_eq!(back, vec![rule]);
    }
}

#[cfg(test)]
#[path = "rules_tests.rs"]
mod rules_tests;
