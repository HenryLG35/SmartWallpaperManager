import type {
  CollectionChapter,
  CollectionPage,
  CollectionSeries,
  Wallpaper,
  WallpaperIndex,
} from "@/types";

/** Format `ch_42` / `ch-1` / `42` as a readable chapter label. */
export function formatChapterLabel(chapterId: string): string {
  const match = chapterId.match(/(\d+)/);
  if (match) {
    const n = parseInt(match[1], 10);
    return `Chapter ${n}`;
  }
  return chapterId
    .replace(/[_-]+/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

/** Numeric chapter sort key extracted from an id like `ch_42`. */
function chapterSortKey(chapterId: string): number {
  const match = chapterId.match(/(\d+)/);
  return match ? parseInt(match[1], 10) : Number.MAX_SAFE_INTEGER;
}

/** Natural-ish filename / title sort when `pageNumber` is absent. */
function filenameSortKey(wallpaper: Wallpaper): string {
  const fromUrl = wallpaper.mainImageUrl.split(/[/\\]/).pop() ?? "";
  return (wallpaper.title || fromUrl).toLowerCase();
}

function sortPages(pages: CollectionPage[]): CollectionPage[] {
  return [...pages].sort((a, b) => {
    const aNum = a.pageNumber;
    const bNum = b.pageNumber;
    if (aNum != null && bNum != null && aNum !== bNum) return aNum - bNum;
    if (aNum != null && bNum == null) return -1;
    if (aNum == null && bNum != null) return 1;
    return filenameSortKey(a.wallpaper).localeCompare(
      filenameSortKey(b.wallpaper),
      undefined,
      { numeric: true },
    );
  });
}

/** Group pages by tag and chapter without changing the library snapshot. */
export function buildCollections(index: WallpaperIndex): CollectionSeries[] {
  const wallpaperById = new Map(index.wallpapers.map((w) => [w.id, w]));
  const series: CollectionSeries[] = [];

  for (const tag of index.tags) {
    const chapterAsgs = index.tagAssignments.filter(
      (a) =>
        a.tagId === tag.id &&
        typeof a.sourceChapter === "string" &&
        a.sourceChapter.trim().length > 0,
    );
    if (!chapterAsgs.length) continue;

    const byChapter = new Map<string, CollectionPage[]>();
    for (const asg of chapterAsgs) {
      const wallpaper = wallpaperById.get(asg.wallpaperId);
      if (!wallpaper) continue;
      const chapterId = asg.sourceChapter!.trim();
      const list = byChapter.get(chapterId) ?? [];
      list.push({
        wallpaper,
        pageNumber: asg.pageNumber ?? null,
        sourceChapter: chapterId,
      });
      byChapter.set(chapterId, list);
    }
    if (byChapter.size === 0) continue;

    const chapters: CollectionChapter[] = [...byChapter.entries()]
      .map(([chapterId, pages]) => {
        const sorted = sortPages(pages);
        return {
          chapterId,
          label: formatChapterLabel(chapterId),
          pageCount: sorted.length,
          pages: sorted,
        };
      })
      .sort(
        (a, b) => chapterSortKey(a.chapterId) - chapterSortKey(b.chapterId),
      );

    const totalPages = chapters.reduce((sum, c) => sum + c.pageCount, 0);
    const coverUrl =
      tag.thumbnailPath ??
      chapters[0]?.pages[0]?.wallpaper.variants[0]?.thumbnailUrl ??
      null;

    series.push({
      tagId: tag.id,
      tagName: tag.name,
      tag,
      chapters,
      totalPages,
      chapterCount: chapters.length,
      coverUrl,
    });
  }

  return series.sort((a, b) => a.tagName.localeCompare(b.tagName));
}

export interface ReadingPosition {
  tagId: string;
  chapterId: string;
  wallpaperId: string;
}

/** Only identifiers survive a render. Removed or restricted pages close the reader. */
export function visibleChapter(
  series: CollectionSeries[],
  position: ReadingPosition | null,
) {
  if (!position) return null;
  const chapter = series
    .find((s) => s.tagId === position.tagId)
    ?.chapters.find((c) => c.chapterId === position.chapterId);
  if (!chapter) return null;
  const index = chapter.pages.findIndex(
    (p) => p.wallpaper.id === position.wallpaperId,
  );
  return index < 0 ? null : { pages: chapter.pages, index };
}
