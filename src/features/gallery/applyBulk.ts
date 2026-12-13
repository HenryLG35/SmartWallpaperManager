import type { WallpaperIndex, WallpaperTagAssignment } from "@/types";
import type { BulkActionPayload } from "./BulkActionModal";
/** Pure index mutation used by gallery bulk apply. */
export function applyBulkToIndex(
  prev: WallpaperIndex,
  ids: string[],
  payload: BulkActionPayload,
): WallpaperIndex {
  const idSet = new Set(ids);

  if (payload.kind === "delete") {
    return {
      ...prev,
      wallpapers: prev.wallpapers.filter((w) => !idSet.has(w.id)),
      tagAssignments: prev.tagAssignments.filter(
        (a) => !idSet.has(a.wallpaperId),
      ),
    };
  }

  if (payload.kind === "rating") {
    return {
      ...prev,
      wallpapers: prev.wallpapers.map((w) =>
        idSet.has(w.id) ? { ...w, rating: payload.rating } : w,
      ),
    };
  }

  if (payload.kind === "tags") {
    const wallpapers = prev.wallpapers.map((w) => {
      if (!idSet.has(w.id)) return w;
      const nextTags = new Set(w.tags);
      for (const name of payload.tagNames) nextTags.add(name);
      return { ...w, tags: Array.from(nextTags) };
    });

    const assignments = [...prev.tagAssignments];

    for (const wallpaperId of ids) {
      for (const tagId of payload.tagIds) {
        const exists = assignments.some(
          (a) => a.wallpaperId === wallpaperId && a.tagId === tagId,
        );
        if (exists) continue;

        const row: WallpaperTagAssignment = {
          wallpaperId,
          tagId,
          isAiGenerated: false,
          isOfficialMedia: false,
          subDistributionType: "none",
        };
        assignments.push(row);
      }
    }

    return { ...prev, wallpapers, tagAssignments: assignments };
  }

  // collection
  const assignments = [...prev.tagAssignments];
  ids.forEach((wallpaperId, i) => {
    const existingIdx = assignments.findIndex(
      (a) =>
        a.wallpaperId === wallpaperId && a.tagId === payload.collectionTagId,
    );
    const row: WallpaperTagAssignment = {
      wallpaperId,
      tagId: payload.collectionTagId,
      isAiGenerated: false,
      isOfficialMedia: false,
      subDistributionType: "none",
      sourceChapter: payload.chapterId,
      pageNumber: i + 1,
    };
    if (existingIdx >= 0)
      assignments[existingIdx] = {
        ...assignments[existingIdx],
        sourceChapter: row.sourceChapter,
        pageNumber: row.pageNumber,
      };
    else assignments.push(row);
  });

  const colTag = prev.tags.find((t) => t.id === payload.collectionTagId);
  const wallpapers = prev.wallpapers.map((w) => {
    if (!idSet.has(w.id) || !colTag) return w;
    if (w.tags.includes(colTag.name)) return w;
    return { ...w, tags: [...w.tags, colTag.name] };
  });

  return { ...prev, wallpapers, tagAssignments: assignments };
}
