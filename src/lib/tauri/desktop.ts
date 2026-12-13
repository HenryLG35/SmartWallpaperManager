import type { SafetyStatus } from "@/lib/safeMode";
import { invoke, isTauri } from "@tauri-apps/api/core";
export interface DesktopMonitor {
  id: string;
  index: number;
  width: number;
  height: number;
  isPortrait: boolean;
}
export type AutomationRulePayload = {
  id: string;
  enabled: boolean;
  trigger:
    | { type: "Interval"; minutes: number }
    | { type: "Daily"; minute: number }
    | { type: "ProcessRunning"; process_name: string }
    | { type: "TimeRange"; start_hour: number; end_hour: number };
  action: { type: "SetTags"; included: string[]; excluded: string[] };
};

/**
 * Persist compiled daemon rules to `{app_data_dir}/.rules.json`
 * (`save_automation_rules`). No-op outside Tauri.
 */
export const loadAutomationRules = () =>
  invoke<AutomationRulePayload[]>("load_automation_rules");
export async function saveAutomationRules(
  rules: AutomationRulePayload[],
): Promise<void> {
  if (!isTauri()) {
    return;
  }
  await invoke<void>("save_automation_rules", { rules });
}

export function getSafeModeState() {
  return invoke<SafetyStatus>("get_safe_mode_state");
}

export function setSafeModeState(
  enabled: boolean,
  expectedRevision: number | null,
) {
  return invoke<SafetyStatus>("set_safe_mode_state", {
    enabled,
    expectedRevision,
  });
}

export function confirmRotationCheck(id: number, revision: number) {
  return invoke<void>("confirm_rotation_check", { id, revision });
}

/** Enable OS autostart (`enable_autostart`). Boot launches get `--minimized`. */
export async function enableAutostart(): Promise<void> {
  if (!isTauri()) {
    return;
  }
  await invoke<void>("enable_autostart");
}

export async function disableAutostart(): Promise<void> {
  if (!isTauri()) {
    return;
  }
  await invoke<void>("disable_autostart");
}

export async function isAutostartEnabled(): Promise<boolean> {
  if (!isTauri()) {
    return false;
  }
  return invoke<boolean>("is_autostart_enabled");
}
export async function getDesktopMonitors(): Promise<DesktopMonitor[]> {
  if (!isTauri()) {
    return [];
  }
  return invoke<DesktopMonitor[]>("get_desktop_monitors");
}

/**
 * Set the OS wallpaper by SQLite id (`set_active_wallpaper_by_id`).
 * Omit monitorId or pass null to update every display.
 */
export async function setActiveWallpaper(
  wallpaperId: string,
  monitorId?: string | null,
): Promise<void> {
  if (!isTauri()) throw new Error("Open the desktop app to set wallpaper");
  await invoke<void>("set_active_wallpaper_by_id", {
    wallpaperId,
    monitorId: monitorId ?? null,
  });
}
