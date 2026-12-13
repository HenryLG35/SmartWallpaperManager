import { invoke } from "@tauri-apps/api/core";
import type { ModelStatus, Wd14Prediction } from "@/types";

interface ImportReport {
  processed: number;
  skipped: number;
  failed: number;
  error: string | null;
}
export const importMedia = (paths: string[], demo = false) =>
  invoke<ImportReport>("import_media", { paths, demo });
export const modelStatus = () => invoke<ModelStatus>("get_ai_model_status");
export const predict = (wallpaperId: string) =>
  invoke<Wd14Prediction>("run_ai_auto_tagger", { wallpaperId });
export interface Suggestion {
  name: string;
  kind: "general" | "character";
  confidence: number;
}
export const acceptTags = (wallpaperId: string, tags: Suggestion[]) =>
  invoke<void>("save_ai_inference", { payload: { wallpaperId, tags } });
