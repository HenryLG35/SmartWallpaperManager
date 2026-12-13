import { Link } from "react-router-dom";
import type { MouseEvent } from "react";
import { Icon } from "@/components/ui/Icon";
import { SafeMediaFrame } from "@/components/ui/SafeMediaFrame";
import { toDisplaySrc, wallpaperGridSrc } from "@/lib/displaySrc";
import { wallpaperHasSensitiveContent } from "@/lib/contentSafety";
import { useContextMenu } from "@/hooks/useContextMenu";
import { useDashboardState } from "@/hooks/useDashboardState";
import { useWallpaperIndex } from "@/hooks/useWallpaperIndex";
import type { Wallpaper } from "@/types";
import type { GalleryTraversalState } from "../galleryTraversal";

interface WallpaperCardProps {
  wallpaper: Wallpaper;
  /** Filtered gallery sequence to carry into WallpaperDetail / Theater Mode. */
  traversal?: GalleryTraversalState;
  /** When true, clicks toggle selection instead of navigating. */
  selectMode?: boolean;
  selected?: boolean;
  onToggleSelect?: (id: string) => void;
}

export function WallpaperCard({
  wallpaper,
  traversal,
  selectMode = false,
  selected = false,
  onToggleSelect,
}: WallpaperCardProps) {
  const { openContextMenu } = useContextMenu();

  function handleContextMenu(e: MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    openContextMenu({
      x: e.clientX,
      y: e.clientY,
      wallpaper,
    });
  }

  const ringClass = selected
    ? "border-primary-container ring-2 ring-primary-container/60 shadow-[0_0_20px_rgba(19,91,236,0.25)]"
    : "border-slate-800/60 hover:border-primary-container/50";

  if (selectMode) {
    return (
      <button
        type="button"
        onClick={() => onToggleSelect?.(wallpaper.id)}
        onContextMenu={handleContextMenu}
        aria-pressed={selected}
        className={`group relative block w-full overflow-hidden rounded-lg border bg-slate-950 text-left transition-all duration-300 ${ringClass}`}
      >
        <CardBody wallpaper={wallpaper} selectMode selected={selected} />
      </button>
    );
  }

  return (
    <Link
      to={`/gallery/${wallpaper.id}`}
      state={traversal ? { galleryTraversal: traversal } : undefined}
      onContextMenu={handleContextMenu}
      className={`group relative block overflow-hidden rounded-lg border bg-slate-950 transition-all duration-300 hover:shadow-[0_0_20px_rgba(19,91,236,0.12)] ${ringClass}`}
    >
      <CardBody wallpaper={wallpaper} selectMode={false} selected={false} />
    </Link>
  );
}

function CardBody({
  wallpaper,
  selectMode,
  selected,
}: {
  wallpaper: Wallpaper;
  selectMode: boolean;
  selected: boolean;
}) {
  const { isSafeModeEnabled } = useDashboardState();
  const { databaseState } = useWallpaperIndex();
  const obfuscate =
    isSafeModeEnabled && wallpaperHasSensitiveContent(wallpaper, databaseState);

  return (
    <>
      <SafeMediaFrame obfuscate={obfuscate} className="aspect-[8/5]">
        <img
          src={toDisplaySrc(wallpaperGridSrc(wallpaper))}
          alt={wallpaper.title}
          loading="lazy"
          className="h-full w-full object-contain"
        />
      </SafeMediaFrame>

      <div className="pointer-events-none absolute inset-0 flex flex-col justify-end bg-gradient-to-t from-slate-950 via-slate-950/50 to-transparent opacity-0 transition-opacity duration-300 group-hover:opacity-100">
        <div className="p-3">
          <p className="truncate text-xs font-semibold text-white">
            {wallpaper.title}
          </p>
          <div className="mt-1 flex items-center justify-between">
            <span className="font-mono text-[10px] text-primary">
              {wallpaper.resolution}
            </span>
            {wallpaper.variants.length > 1 && (
              <span className="text-[10px] text-slate-400">
                {wallpaper.variants.length} versions
              </span>
            )}
          </div>
        </div>
      </div>

      {wallpaper.needsReview && !selectMode && (
        <span className="absolute right-2 top-2 rounded bg-black/60 px-2 py-1 text-[10px] text-white">
          Pending
        </span>
      )}
      {selectMode && (
        <div
          className={`absolute left-2 top-2 z-20 flex h-5 w-5 items-center justify-center rounded border backdrop-blur-sm transition-colors ${
            selected
              ? "border-primary-container bg-primary-container text-white"
              : "border-slate-500 bg-black/50 text-transparent"
          }`}
        >
          <Icon name="check" className="text-[14px]" />
        </div>
      )}

      {!selectMode && wallpaper.isFavorite && (
        <div className="absolute left-2 top-2 z-20 rounded-full border border-amber-500/40 bg-black/60 p-1 backdrop-blur-sm">
          <Icon name="star" fill className="text-[12px] text-amber-400" />
        </div>
      )}

      {selectMode && wallpaper.isFavorite && (
        <div className="absolute right-2 top-2 z-20 rounded-full border border-amber-500/40 bg-black/60 p-1 backdrop-blur-sm">
          <Icon name="star" fill className="text-[12px] text-amber-400" />
        </div>
      )}

      {wallpaper.tags.length > 0 && (
        <div className="pointer-events-none absolute bottom-2 left-2 z-10 rounded bg-black/50 px-1.5 py-0.5 backdrop-blur-sm opacity-0 transition-opacity duration-300 group-hover:opacity-100">
          <span className="font-mono text-[9px] text-slate-400">
            {wallpaper.tags.length} tags
          </span>
        </div>
      )}
    </>
  );
}
