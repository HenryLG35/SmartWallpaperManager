import { invoke } from "@tauri-apps/api/core";

export interface AutomationStatus {
  paused: boolean;
  revision: number;
}

export function getAutomationStatus(): Promise<AutomationStatus> {
  return invoke("get_automation_status");
}

export function setAutomationPaused(
  paused: boolean,
): Promise<AutomationStatus> {
  return invoke("set_automation_paused", { paused });
}
