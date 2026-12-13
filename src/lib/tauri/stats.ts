import { invoke } from "@tauri-apps/api/core";
import type { SystemStats } from "@/types";

export async function getSystemStats(): Promise<SystemStats> {
  return invoke("get_system_stats");
}
