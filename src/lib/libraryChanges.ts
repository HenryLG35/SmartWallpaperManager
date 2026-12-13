import type { WallpaperIndex } from "@/types";
export interface LibraryChange {
  entity: "wallpaper" | "tag" | "assignment";
  id: string;
  tagId?: string;
  before: unknown | null;
  after: unknown | null;
}
/** Send only changed entities; before values let SQL reject stale overwrites. */
export function diffLibrary(
  before: WallpaperIndex,
  after: WallpaperIndex,
): LibraryChange[] {
  const changes: LibraryChange[] = [];
  for (const [collection, entity] of [
    ["wallpapers", "wallpaper"],
    ["tags", "tag"],
    ["tagAssignments", "assignment"],
  ] as const) {
    type Row = WallpaperIndex[typeof collection][number];
    const key = (v: Row) =>
      "wallpaperId" in v ? JSON.stringify([v.wallpaperId, v.tagId]) : v.id;
    const oldRows = new Map<string, Row>(
      before[collection].map((v) => [key(v), v]),
    );
    const newRows = new Map<string, Row>(
      after[collection].map((v) => [key(v), v]),
    );
    for (const id of new Set([...oldRows.keys(), ...newRows.keys()])) {
      const previous = oldRows.get(id) ?? null;
      const next = newRows.get(id) ?? null;
      if (JSON.stringify(previous) === JSON.stringify(next)) continue;
      const row = next ?? previous;
      if (!row) continue;
      changes.push({
        entity,
        ...("wallpaperId" in row
          ? { id: row.wallpaperId, tagId: row.tagId }
          : { id: row.id }),
        before: previous,
        after: next,
      });
    }
  }
  return changes;
}
