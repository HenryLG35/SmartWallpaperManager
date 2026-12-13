import { useEffect, useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { toDisplaySrc, wallpaperFullSrc } from "@/lib/displaySrc";
import { useDashboardState } from "@/hooks/useDashboardState";
import { useWallpaperIndex } from "@/hooks/useWallpaperIndex";
import type { CollectionChapter, CollectionSeries } from "@/types";
import { visibleChapter, type ReadingPosition } from "./collections";
import { TheaterMode } from "./TheaterMode";

interface CollectionsViewProps {
  className?: string;
}

function franchiseLabel(series: CollectionSeries): string | null {
  const cat = series.tag.category;
  if (cat.type === "fictionalCharacter") {
    return cat.franchise;
  }
  return null;
}

export function CollectionsView({ className = "" }: CollectionsViewProps) {
  const { collections } = useWallpaperIndex();
  const { pushLog } = useDashboardState();

  const [expandedTagId, setExpandedTagId] = useState<string | null>(
    collections[0]?.tagId ?? null,
  );
  const [position, setPosition] = useState<ReadingPosition | null>(null);
  const reader = visibleChapter(collections, position);
  useEffect(() => {
    if (position && !reader) setPosition(null);
  }, [position, reader]);

  function toggleSeries(tagId: string) {
    setExpandedTagId((prev) => (prev === tagId ? null : tagId));
  }

  function handleReadChapter(
    series: CollectionSeries,
    chapter: CollectionChapter,
  ) {
    const first = chapter.pages[0];
    if (!first) return;
    setPosition({
      tagId: series.tagId,
      chapterId: chapter.chapterId,
      wallpaperId: first.wallpaper.id,
    });
    pushLog("SYS", "Opened collection chapter.");
  }

  if (collections.length === 0) {
    return (
      <div
        className={`flex flex-col items-center justify-center py-24 text-center ${className}`}
      >
        <Icon name="menu_book" className="mb-4 text-[48px] text-slate-700" />
        <p className="text-sm font-semibold text-slate-400">
          No collections yet
        </p>
        <p className="mt-1 max-w-sm text-xs text-slate-600">
          Assign a series tag with{" "}
          <span className="font-mono text-slate-500">sourceChapter</span>{" "}
          metadata (e.g. <span className="font-mono text-slate-500">ch_01</span>
          ) to group panels into readable chapters.
        </p>
      </div>
    );
  }

  return (
    <div className={`space-y-4 ${className}`}>
      {collections.map((series) => {
        const expanded = expandedTagId === series.tagId;
        const franchise = franchiseLabel(series);

        return (
          <div
            key={series.tagId}
            className="overflow-hidden rounded-xl border border-slate-800 bg-surface-container"
          >
            <button
              type="button"
              onClick={() => toggleSeries(series.tagId)}
              className="flex w-full items-stretch gap-4 p-4 text-left transition-colors hover:bg-surface-container-high/60"
            >
              <div className="h-20 w-16 shrink-0 overflow-hidden rounded-lg border border-slate-800 bg-slate-900">
                {series.coverUrl ? (
                  <img
                    src={toDisplaySrc(series.coverUrl)}
                    alt={series.tagName}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-slate-600">
                    <Icon name="menu_book" className="text-[28px]" />
                  </div>
                )}
              </div>

              <div className="min-w-0 flex-1 py-0.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="truncate text-sm font-bold text-on-surface">
                      {series.tagName}
                    </h3>
                    {franchise && (
                      <p className="mt-0.5 truncate text-[11px] text-slate-500">
                        {franchise}
                      </p>
                    )}
                  </div>
                  <Icon
                    name={expanded ? "expand_less" : "expand_more"}
                    className="mt-0.5 shrink-0 text-[22px] text-slate-500"
                  />
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <span className="rounded-full border border-violet-900/40 bg-violet-950/40 px-2 py-0.5 font-mono text-[10px] text-violet-300">
                    {series.chapterCount} chapter
                    {series.chapterCount === 1 ? "" : "s"}
                  </span>
                  <span className="rounded-full border border-slate-800 bg-surface-container-high px-2 py-0.5 font-mono text-[10px] text-slate-400">
                    {series.totalPages} page{series.totalPages === 1 ? "" : "s"}
                  </span>
                  <span className="rounded-full border border-slate-800 px-2 py-0.5 text-[10px] text-slate-500">
                    Collection
                  </span>
                </div>
              </div>
            </button>

            {expanded && (
              <div className="border-t border-slate-800 bg-background/40 px-4 py-3">
                <p className="mb-2 text-[10px] font-bold uppercase tracking-widest text-slate-600">
                  Chapters
                </p>
                <ul className="flex flex-col gap-1.5">
                  {series.chapters.map((chapter) => (
                    <li
                      key={chapter.chapterId}
                      className="flex items-center gap-3 rounded-lg border border-slate-800/80 bg-surface-container px-3 py-2.5"
                    >
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-slate-800 bg-surface-container-high">
                        <Icon
                          name="auto_stories"
                          className="text-[16px] text-primary"
                        />
                      </div>

                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-semibold text-on-surface">
                          {chapter.label}
                        </p>
                        <p className="font-mono text-[10px] text-slate-600">
                          {chapter.chapterId}
                        </p>
                      </div>

                      <span className="shrink-0 rounded-full border border-slate-800 bg-surface-container-high px-2 py-0.5 font-mono text-[10px] text-slate-400">
                        {chapter.pageCount} pg
                      </span>

                      <button
                        type="button"
                        onClick={() => handleReadChapter(series, chapter)}
                        className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-primary-container px-3 py-1.5 text-[11px] font-bold uppercase tracking-wider text-white shadow-[0_0_12px_rgba(19,91,236,0.25)] transition-all hover:brightness-110"
                      >
                        <Icon name="play_arrow" className="text-[16px]" />
                        Read Chapter
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        );
      })}

      {reader && position && (
        <TheaterMode
          items={reader.pages.map(({ wallpaper }, i) => ({
            id: wallpaper.id,
            wallpaperId: wallpaper.id,
            src: wallpaperFullSrc(wallpaper),
            label: "Page " + (i + 1),
          }))}
          index={reader.index}
          onIndexChange={(_, item) =>
            setPosition({ ...position, wallpaperId: item.wallpaperId })
          }
          onClose={() => setPosition(null)}
        />
      )}
    </div>
  );
}
