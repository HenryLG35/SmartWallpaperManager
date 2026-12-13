import { invoke } from "@tauri-apps/api/core";
import type { WallpaperIndex } from "@/types";
import { diffLibrary } from "@/lib/libraryChanges";
export function getWallpaperIndex(): Promise<WallpaperIndex> {
  return invoke("get_library_snapshot");
}
export async function applyLibraryChanges(
  before: WallpaperIndex,
  after: WallpaperIndex,
  reviewedIds: string[] = [],
): Promise<void> {
  await invoke("mutate_library", {
    changes: diffLibrary(before, after),
    reviewedIds,
  });
}
