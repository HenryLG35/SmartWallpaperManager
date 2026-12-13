import { mediaDateTime } from "@/lib/mediaPresentation";
import { useMemo, useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { applyBulkToIndex } from "./applyBulk";
import { Link } from "react-router-dom";
import { useDashboardState } from "@/hooks/useDashboardState";
import { useWallpaperIndex } from "@/hooks/useWallpaperIndex";

import { AdvancedSearchBuilder } from "./AdvancedSearchBuilder";
import {
  BulkActionModal,
  type BulkActionKind,
  type BulkActionPayload,
} from "./BulkActionModal";
import { CollectionsView } from "./CollectionsView";
import { buildGalleryTraversal } from "./galleryTraversal";
import { evaluateQueryFilters, type QueryFilter } from "./queryFilters";
import { VirtualGallery } from "./VirtualGallery";

type SortKey = "dateAdded" | "title" | "fileSize";
type FilterKey = "All" | "Favorites" | "Ultrawide" | "Portrait";
type ViewMode = "grid" | "collections";

const FILTERS: FilterKey[] = ["All", "Favorites", "Ultrawide", "Portrait"];

const SORT_OPTIONS: { value: SortKey; label: string }[] = [
  { value: "dateAdded", label: "Date Added" },
  { value: "title", label: "Name A–Z" },
  { value: "fileSize", label: "File Size" },
];

export function GalleryPage() {
  const { pushLog } = useDashboardState();
  const { databaseState, collections, setDatabaseState } = useWallpaperIndex();

  const wallpapers = databaseState.wallpapers;
  const [search, setSearch] = useState("");
  const [viewMode, setViewMode] = useState<ViewMode>("grid");
  const [queryFilters, setQueryFilters] = useState<QueryFilter[]>([]);
  const [sort, setSort] = useState<SortKey>("dateAdded");
  const [activeFilter, setActiveFilter] = useState<FilterKey>("All");
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkAction, setBulkAction] = useState<BulkActionKind | null>(null);

  const filtered = useMemo(() => {
    let result = evaluateQueryFilters(wallpapers, queryFilters, databaseState);

    const term = search.trim().toLowerCase();
    if (term)
      result = result.filter((w) =>
        [w.title, ...w.tags].some((t) => t.toLowerCase().includes(term)),
      );
    if (activeFilter === "Favorites") {
      result = result.filter((w) => w.isFavorite);
    } else if (activeFilter === "Ultrawide") {
      result = result.filter(
        (w) => !!w.width && !!w.height && w.width / w.height > 2,
      );
    } else if (activeFilter === "Portrait") {
      result = result.filter((w) => w.isPortrait);
    }

    return [...result].sort((a, b) => {
      if (sort === "title") return a.title.localeCompare(b.title);
      if (sort === "fileSize")
        return parseFloat(a.fileSize) - parseFloat(b.fileSize);
      return mediaDateTime(b.dateAdded) - mediaDateTime(a.dateAdded);
    });
  }, [wallpapers, queryFilters, databaseState, sort, activeFilter, search]);

  function clearAllFilters() {
    setSearch("");
    setQueryFilters([]);
    setActiveFilter("All");
  }

  function toggleSelectMode() {
    setSelectMode((prev) => {
      if (prev) setSelectedIds(new Set());
      return !prev;
    });
    setBulkAction(null);
  }

  function toggleSelect(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function selectAllFiltered() {
    setSelectedIds(new Set(filtered.map((w) => w.id)));
  }

  function clearSelection() {
    setSelectedIds(new Set());
  }

  async function applyBulk(payload: BulkActionPayload) {
    const ids = filtered.filter((w) => selectedIds.has(w.id)).map((w) => w.id);
    if (ids.length === 0) return;

    try {
      await setDatabaseState((prev) => applyBulkToIndex(prev, ids, payload), {
        silent: true,
      });
    } catch {
      return;
    }

    if (payload.kind === "tags") {
      pushLog(
        "SYNC",
        `[Bulk Edit]: Applied ${payload.tagNames.length} tag${payload.tagNames.length === 1 ? "" : "s"} to ${ids.length} item${ids.length === 1 ? "" : "s"}`,
      );
    } else if (payload.kind === "rating") {
      pushLog(
        "SYNC",
        `[Bulk Edit]: Set rating ${payload.rating} on ${ids.length} item${ids.length === 1 ? "" : "s"}`,
      );
    } else if (payload.kind === "collection") {
      pushLog(
        "SYNC",
        `[Bulk Edit]: Assigned ${ids.length} item${ids.length === 1 ? "" : "s"} to collection "${payload.collectionName}" (${payload.chapterId})`,
      );
    } else {
      pushLog(
        "SYNC",
        `[Bulk Edit]: Removed ${ids.length} item${ids.length === 1 ? "" : "s"} from index`,
      );
    }

    setSelectedIds(new Set());
    setBulkAction(null);
  }

  const hasActiveFilters =
    !!search || queryFilters.length > 0 || activeFilter !== "All";
  const isCollections = viewMode === "collections";
  const selectedCount = selectedIds.size;

  const galleryTraversal = useMemo(
    () =>
      buildGalleryTraversal(
        filtered,
        hasActiveFilters ? "Filtered Set" : "Gallery",
      ),
    [filtered, hasActiveFilters],
  );

  return (
    <div className={selectedCount > 0 && selectMode ? "pb-24" : undefined}>
      <div className="sticky top-0 z-10 border-b border-slate-800 bg-background/95 pb-4 pt-4 backdrop-blur-sm">
        {viewMode === "grid" && (
          <input
            type="search"
            aria-label="Search gallery"
            className="mb-3 w-full rounded-lg border border-slate-700 bg-surface-container-low px-4 py-2 text-sm"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Find images by title or tag…"
          />
        )}
        <div className="flex flex-wrap items-start gap-3">
          {/* Grid / Collections toggle */}
          <div className="flex shrink-0 rounded-lg border border-slate-800 bg-surface-container p-0.5">
            <button
              type="button"
              onClick={() => {
                setViewMode("grid");
              }}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-[11px] font-medium transition-colors ${
                viewMode === "grid"
                  ? "bg-primary-container text-white shadow-[0_0_10px_rgba(19,91,236,0.3)]"
                  : "text-slate-400 hover:text-white"
              }`}
            >
              <Icon name="grid_view" className="text-[15px]" />
              Grid View
            </button>
            <button
              type="button"
              onClick={() => {
                setViewMode("collections");
                setSelectMode(false);
                setSelectedIds(new Set());
              }}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-[11px] font-medium transition-colors ${
                viewMode === "collections"
                  ? "bg-primary-container text-white shadow-[0_0_10px_rgba(19,91,236,0.3)]"
                  : "text-slate-400 hover:text-white"
              }`}
            >
              <Icon name="menu_book" className="text-[15px]" />
              Collections
            </button>
          </div>

          {!isCollections && (
            <div className="min-w-0 flex-1">
              <AdvancedSearchBuilder
                availableTags={databaseState.tags}
                filters={queryFilters}
                onFiltersChange={setQueryFilters}
              />
            </div>
          )}

          {isCollections && (
            <p className="min-w-0 flex-1 pt-2 text-[11px] text-slate-500">
              Series → Chapters → Pages · continuous reading via Theater Mode
            </p>
          )}

          {!isCollections && (
            <>
              <button
                type="button"
                onClick={toggleSelectMode}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-md border px-3 py-2 text-[11px] font-bold uppercase tracking-widest transition-colors ${
                  selectMode
                    ? "border-primary-container/50 bg-primary-container/15 text-primary"
                    : "border-slate-800 bg-surface-container text-slate-400 hover:text-white"
                }`}
              >
                <Icon name="checklist" className="text-[16px]" />
                {selectMode ? "Selecting" : "Select Mode"}
              </button>

              <div className="relative shrink-0">
                <Icon
                  name="sort"
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[16px] text-slate-500"
                />
                <select
                  value={sort}
                  onChange={(e) => setSort(e.target.value as SortKey)}
                  className="appearance-none rounded border border-slate-800 bg-surface-container py-2 pl-9 pr-8 text-xs text-on-surface focus:border-primary-container/60 focus:outline-none transition-colors cursor-pointer"
                >
                  {SORT_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
                <Icon
                  name="expand_more"
                  className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-[16px] text-slate-500"
                />
              </div>
            </>
          )}

          <span className="shrink-0 pt-2 font-mono text-[10px] text-slate-500 whitespace-nowrap">
            {isCollections
              ? `${collections.length} series`
              : `${filtered.length} / ${wallpapers.length} wallpapers`}
          </span>
        </div>

        {/* Grid filters */}
        {!isCollections && (
          <div className="mt-3 flex items-center gap-2">
            {FILTERS.map((f) => (
              <button
                key={f}
                onClick={() => setActiveFilter(f)}
                className={`rounded-full px-3 py-1 text-[11px] font-medium transition-colors ${
                  activeFilter === f
                    ? "bg-primary-container text-white shadow-[0_0_10px_rgba(19,91,236,0.3)]"
                    : "border border-slate-800 bg-surface-container text-slate-400 hover:text-white"
                }`}
              >
                {f}
              </button>
            ))}
            {selectMode && filtered.length > 0 && (
              <button
                type="button"
                onClick={
                  selectedCount === filtered.length
                    ? clearSelection
                    : selectAllFiltered
                }
                className="ml-auto text-[10px] font-bold uppercase tracking-widest text-primary hover:underline"
              >
                {selectedCount === filtered.length ? "Clear all" : "Select all"}
              </button>
            )}
          </div>
        )}
      </div>

      <div className="py-6">
        {isCollections ? (
          <CollectionsView />
        ) : filtered.length > 0 ? (
          <VirtualGallery
            wallpapers={filtered}
            traversal={galleryTraversal}
            selectMode={selectMode}
            selectedIds={selectedIds}
            onToggleSelect={toggleSelect}
          />
        ) : (
          <div className="flex flex-col items-center justify-center py-24 text-center">
            <Icon
              name="image_search"
              className="text-[48px] text-slate-700 mb-4"
            />
            <p className="text-sm font-semibold text-slate-400">
              No wallpapers found
            </p>
            <p className="mt-1 text-xs text-slate-600">
              {hasActiveFilters ? (
                "Try adjusting the filters."
              ) : (
                <Link className="text-primary" to="/upload">
                  Import files or add six demo illustrations
                </Link>
              )}
            </p>
            {hasActiveFilters && (
              <button
                onClick={clearAllFilters}
                className="mt-4 rounded border border-slate-800 px-4 py-1.5 text-xs text-slate-400 hover:text-white transition-colors"
              >
                Clear filters
              </button>
            )}
          </div>
        )}
      </div>

      {/* Floating bulk action bar */}
      {selectMode && selectedCount > 0 && (
        <div className="fixed bottom-6 left-1/2 z-40 flex -translate-x-1/2 items-center gap-3 rounded-xl border border-slate-700 bg-slate-950/95 px-4 py-3 shadow-2xl backdrop-blur-md">
          <span className="font-mono text-[11px] font-bold text-primary whitespace-nowrap">
            {selectedCount} item{selectedCount === 1 ? "" : "s"} selected
          </span>
          <span className="h-4 w-px bg-slate-700" />
          <button
            type="button"
            onClick={() => setBulkAction("tags")}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 px-3 py-1.5 text-[10px] font-bold uppercase tracking-widest text-slate-300 hover:border-primary-container/40 hover:text-primary transition-colors"
          >
            <Icon name="label" className="text-[14px]" />
            Add Tags
          </button>
          <button
            type="button"
            onClick={() => setBulkAction("rating")}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 px-3 py-1.5 text-[10px] font-bold uppercase tracking-widest text-slate-300 hover:border-primary-container/40 hover:text-primary transition-colors"
          >
            <Icon name="star" className="text-[14px]" />
            Set Rating
          </button>
          <button
            type="button"
            onClick={() => setBulkAction("collection")}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 px-3 py-1.5 text-[10px] font-bold uppercase tracking-widest text-slate-300 hover:border-primary-container/40 hover:text-primary transition-colors"
          >
            <Icon name="menu_book" className="text-[14px]" />
            Assign to Collection
          </button>
          <button
            type="button"
            onClick={() => setBulkAction("delete")}
            className="inline-flex items-center gap-1.5 rounded-md border border-red-900/50 px-3 py-1.5 text-[10px] font-bold uppercase tracking-widest text-red-400 hover:bg-red-950/40 transition-colors"
          >
            <Icon name="delete" className="text-[14px]" />
            Remove Selected
          </button>
          <button
            type="button"
            onClick={clearSelection}
            className="ml-1 rounded p-1.5 text-slate-500 hover:text-white"
            aria-label="Clear selection"
          >
            <Icon name="close" className="text-[16px]" />
          </button>
        </div>
      )}

      <BulkActionModal
        open={bulkAction != null}
        action={bulkAction}
        selectedCount={selectedCount}
        availableTags={databaseState.tags}
        collections={collections}
        onClose={() => setBulkAction(null)}
        onSubmit={applyBulk}
      />
    </div>
  );
}
