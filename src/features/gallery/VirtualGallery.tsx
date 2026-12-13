import { useLayoutEffect, useRef, useState } from "react";
import { gridWindow } from "./gridWindow";
import type { Wallpaper } from "@/types";
import type { GalleryTraversalState } from "./galleryTraversal";
import { WallpaperCard } from "./components/WallpaperCard";

interface VirtualGalleryProps {
  wallpapers: Wallpaper[];
  traversal?: GalleryTraversalState;
  selectMode?: boolean;
  selectedIds?: Set<string>;
  onToggleSelect?: (id: string) => void;
}

export function VirtualGallery({
  wallpapers,
  traversal,
  selectMode = false,
  selectedIds,
  onToggleSelect,
}: VirtualGalleryProps) {
  const grid = useRef<HTMLDivElement>(null);
  const [view, setView] = useState(() =>
    gridWindow(wallpapers.length, 960, 0, 800),
  );
  useLayoutEffect(() => {
    const element = grid.current;
    const root = element?.closest("main");
    if (!root || !element) return;
    function update() {
      if (!element || !root || !element.clientWidth) return;
      const offset =
        root.getBoundingClientRect().top - element.getBoundingClientRect().top;
      const next = gridWindow(
        wallpapers.length,
        element.clientWidth,
        offset,
        root.clientHeight,
      );
      setView((prev) =>
        prev.start === next.start &&
        prev.end === next.end &&
        prev.top === next.top &&
        prev.bottom === next.bottom &&
        prev.columns === next.columns
          ? prev
          : next,
      );
    }
    update();
    const observer = new ResizeObserver(update);
    observer.observe(root);
    observer.observe(element);
    root.addEventListener("scroll", update, { passive: true });
    return () => {
      observer.disconnect();
      root.removeEventListener("scroll", update);
    };
  }, [wallpapers]);
  return (
    <div
      ref={grid}
      className="grid w-full gap-4"
      style={{
        gridTemplateColumns: "repeat(" + view.columns + ", minmax(0, 1fr))",
        paddingTop: view.top,
        paddingBottom: view.bottom,
      }}
    >
      {wallpapers.slice(view.start, view.end).map((w) => (
        <WallpaperCard
          key={w.id}
          wallpaper={w}
          traversal={traversal}
          selectMode={selectMode}
          selected={selectedIds?.has(w.id)}
          onToggleSelect={onToggleSelect}
        />
      ))}
    </div>
  );
}
