import type { TagCategory, Wallpaper, WallpaperIndex } from "@/types";

export type QueryFilterType = "tag" | "category" | "rating" | "source";

/** Comparison operator; availability depends on `type`. */
export type QueryFilterOperator = "includes" | "excludes" | ">" | "<" | "=";

/** A single active query pill in the advanced search builder. */
export interface QueryFilter {
  id: string;
  type: QueryFilterType;
  operator: QueryFilterOperator;
  value: string;
}

export const OPERATORS_BY_TYPE: Record<QueryFilterType, QueryFilterOperator[]> =
  {
    tag: ["includes", "excludes"],
    category: ["includes", "excludes"],
    source: ["includes", "excludes"],
    rating: [">", "<", "="],
  };

export const TYPE_LABELS: Record<QueryFilterType, string> = {
  tag: "Tag",
  category: "Category",
  rating: "Rating",
  source: "Source",
};

export const CATEGORY_OPTIONS = [
  { value: "descriptory", label: "Descriptive" },
  { value: "artist", label: "Artist" },
  { value: "fictionalCharacter", label: "Fictional Character" },
] as const;

export const SOURCE_OPTIONS = [
  { value: "official", label: "Official Media" },
  { value: "ai", label: "AI generated" },
  { value: "manga", label: "Manga" },
  { value: "anime", label: "Anime" },
  { value: "screencap", label: "Screencap" },
  { value: "videoGame", label: "Video Game" },
  { value: "lightNovel", label: "Light Novel" },
] as const;

export const RATING_OPTIONS = ["1", "2", "3", "4", "5"] as const;

/** Missing ratings are excluded from comparisons. */
export function deriveWallpaperRating(wallpaper: Wallpaper): number | null {
  if (
    typeof wallpaper.rating === "number" &&
    wallpaper.rating >= 1 &&
    wallpaper.rating <= 5
  ) {
    return wallpaper.rating;
  }
  return null;
}

function wallpaperTagNames(
  wallpaper: Wallpaper,
  index: WallpaperIndex,
): string[] {
  const fromStrings = wallpaper.tags.map((t) => t.toLowerCase());
  const fromTaxonomy = index.tagAssignments
    .filter((a) => a.wallpaperId === wallpaper.id)
    .map((a) => index.tags.find((t) => t.id === a.tagId)?.name.toLowerCase())
    .filter((n): n is string => Boolean(n));
  return [...new Set([...fromStrings, ...fromTaxonomy])];
}

function wallpaperCategories(
  wallpaper: Wallpaper,
  index: WallpaperIndex,
): string[] {
  const cats = index.tagAssignments
    .filter((a) => a.wallpaperId === wallpaper.id)
    .map((a) => index.tags.find((t) => t.id === a.tagId)?.category.type)
    .filter((c): c is TagCategory["type"] => Boolean(c));
  return [...new Set(cats)];
}

function wallpaperSources(
  wallpaper: Wallpaper,
  index: WallpaperIndex,
): string[] {
  const sources: string[] = [];
  for (const a of index.tagAssignments.filter(
    (x) => x.wallpaperId === wallpaper.id,
  )) {
    if (a.isAiGenerated) sources.push("ai");
    if (a.isOfficialMedia) sources.push("official");
    if (a.subDistributionType && a.subDistributionType !== "none")
      sources.push(a.subDistributionType);
  }
  return [...new Set(sources)];
}

function compareRating(
  actual: number,
  operator: QueryFilterOperator,
  target: number,
): boolean {
  if (operator === ">") return actual > target;
  if (operator === "<") return actual < target;
  return actual === target;
}

function matchesIncludeExclude(
  haystack: string[],
  operator: QueryFilterOperator,
  needle: string,
): boolean {
  const hit = haystack.some((h) => h.toLowerCase().includes(needle));
  return operator === "includes" ? hit : !hit;
}

/** Returns true when a wallpaper satisfies a single query filter. */
export function wallpaperMatchesFilter(
  wallpaper: Wallpaper,
  filter: QueryFilter,
  index: WallpaperIndex,
): boolean {
  const value = filter.value.trim().toLowerCase();
  if (!value && filter.type !== "rating") return true;

  switch (filter.type) {
    case "tag":
      return matchesIncludeExclude(
        wallpaperTagNames(wallpaper, index),
        filter.operator,
        value,
      );
    case "category":
      return matchesIncludeExclude(
        wallpaperCategories(wallpaper, index),
        filter.operator,
        value,
      );
    case "source":
      return matchesIncludeExclude(
        wallpaperSources(wallpaper, index),
        filter.operator,
        value,
      );
    case "rating": {
      const target = parseInt(filter.value, 10);
      if (Number.isNaN(target)) return true;
      const actual = deriveWallpaperRating(wallpaper);
      return actual !== null && compareRating(actual, filter.operator, target);
    }
    default:
      return true;
  }
}

/** A wallpaper must satisfy every active filter (AND semantics). */
export function evaluateQueryFilters(
  wallpapers: Wallpaper[],
  filters: QueryFilter[],
  index: WallpaperIndex,
): Wallpaper[] {
  if (filters.length === 0) return wallpapers;
  return wallpapers.filter((w) =>
    filters.every((f) => wallpaperMatchesFilter(w, f, index)),
  );
}

/** Human-readable label for a filter pill. */
export function formatFilterLabel(filter: QueryFilter): string {
  const typeLabel = TYPE_LABELS[filter.type];
  const op =
    filter.operator === "includes"
      ? ""
      : filter.operator === "excludes"
        ? "Exclude: "
        : `${filter.operator} `;

  let valueLabel = filter.value;
  if (filter.type === "category") {
    valueLabel =
      CATEGORY_OPTIONS.find((o) => o.value === filter.value)?.label ??
      filter.value;
  } else if (filter.type === "source") {
    valueLabel =
      SOURCE_OPTIONS.find((o) => o.value === filter.value)?.label ??
      filter.value;
  } else if (filter.type === "rating") {
    return `Rating ${filter.operator} ${filter.value}`;
  } else if (filter.type === "tag") {
    return filter.operator === "excludes"
      ? `Exclude: ${filter.value}`
      : `Tag: ${filter.value}`;
  }

  return filter.operator === "excludes"
    ? `${op}${valueLabel}`
    : `${typeLabel}: ${valueLabel}`;
}

export function isExcludeFilter(filter: QueryFilter): boolean {
  return filter.operator === "excludes";
}
