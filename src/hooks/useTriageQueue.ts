import { useMemo } from "react";
import type { Wallpaper } from "@/types";
import { useWallpaperIndex } from "./useWallpaperIndex";

export function isTriageCandidate(
  wallpaper: Wallpaper,
  assignedWallpaperIds: Set<string>,
): boolean {
  if (wallpaper.needsReview != null) return wallpaper.needsReview;
  return !assignedWallpaperIds.has(wallpaper.id);
}

export function useTriageQueue() {
  const { databaseState, setDatabaseState, collections } = useWallpaperIndex();

  // The library provider already projects only visible records.
  const inbox = useMemo(() => {
    const assigned = new Set(
      databaseState.tagAssignments.map((a) => a.wallpaperId),
    );
    return databaseState.wallpapers.filter((w) =>
      isTriageCandidate(w, assigned),
    );
  }, [databaseState]);

  return {
    inbox,
    count: inbox.length,
    databaseState,
    setDatabaseState,
    collections,
  };
}
