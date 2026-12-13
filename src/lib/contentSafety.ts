/** Shared classification and visibility rules for the local library. */
import type { TagDefinition, Wallpaper, WallpaperIndex } from "@/types";

/** Fallback names treated as sensitive when taxonomy flag is missing. */
export const SENSITIVE_TAG_NAME_FALLBACKS = new Set([
  "nsfw",
  "explicit",
  "adult",
  "sensitive",
]);

export function tagIsSensitive(tag: TagDefinition | undefined): boolean {
  if (!tag) return false;
  if (tag.isSensitive) return true;
  return SENSITIVE_TAG_NAME_FALLBACKS.has(tag.name.trim().toLowerCase());
}

/** True when any assigned taxonomy tag is sensitive, or string tags match fallbacks. */
export function wallpaperHasSensitiveContent(
  wallpaper: Wallpaper,
  index: WallpaperIndex,
): boolean {
  for (const name of wallpaper.tags) {
    if (SENSITIVE_TAG_NAME_FALLBACKS.has(name.trim().toLowerCase()))
      return true;
  }

  const asgs = index.tagAssignments.filter(
    (a) => a.wallpaperId === wallpaper.id,
  );
  for (const a of asgs) {
    const tag = index.tags.find((t) => t.id === a.tagId);
    if (tagIsSensitive(tag)) return true;
  }

  return false;
}

/** Keep mutations on the complete index while projecting only visible rows. */
export function visibleIndex(
  index: WallpaperIndex,
  enabled: boolean,
): WallpaperIndex {
  if (!enabled) return index;
  const hiddenTags = new Set(
    index.tags.filter(tagIsSensitive).map((t) => t.id),
  );
  const hidden = new Set(
    index.tagAssignments
      .filter((a) => hiddenTags.has(a.tagId))
      .map((a) => a.wallpaperId),
  );
  const wallpapers = index.wallpapers.filter(
    (w) =>
      !hidden.has(w.id) &&
      !w.tags.some((t) =>
        SENSITIVE_TAG_NAME_FALLBACKS.has(t.trim().toLowerCase()),
      ),
  );
  const ids = new Set(wallpapers.map((w) => w.id));
  return {
    ...index,
    wallpapers,
    tags: index.tags.filter((t) => !hiddenTags.has(t.id)),
    tagAssignments: index.tagAssignments.filter((a) => ids.has(a.wallpaperId)),
  };
}
