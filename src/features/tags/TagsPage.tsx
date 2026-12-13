import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Icon } from "@/components/ui/Icon";
import { toDisplaySrc } from "@/lib/displaySrc";
import { useWallpaperIndex } from "@/hooks/useWallpaperIndex";
import type { TagDefinition } from "@/types";
import { TagEditorModal } from "./TagEditorModal";

type CategoryFilter = "all" | "descriptory" | "artist" | "fictionalCharacter";

const FILTERS: { id: CategoryFilter; label: string; icon: string }[] = [
  { id: "all", label: "All", icon: "sell" },
  { id: "descriptory", label: "Descriptive", icon: "label" },
  { id: "artist", label: "Artist", icon: "brush" },
  { id: "fictionalCharacter", label: "Fictional", icon: "auto_awesome" },
];

const CATEGORY_STYLES: Record<string, { badge: string; glow: string }> = {
  descriptory: {
    badge: "bg-slate-800/60 text-slate-300 border-slate-700",
    glow: "",
  },
  artist: {
    badge: "bg-primary-container/15 text-primary border-primary-container/30",
    glow: "rgba(19,91,236,0.15)",
  },
  fictionalCharacter: {
    badge: "bg-[#1a0d3a]/80 text-[#c084fc] border-[#7c3aed]/40",
    glow: "rgba(124,58,237,0.12)",
  },
};

const CATEGORY_LABELS: Record<string, string> = {
  descriptory: "Descriptive",
  artist: "Artist",
  fictionalCharacter: "Fictional Character",
};

function TagCard({
  tag,
  wallpaperCount,
}: {
  tag: TagDefinition;
  wallpaperCount: number;
}) {
  const navigate = useNavigate();
  const style =
    CATEGORY_STYLES[tag.category.type] ?? CATEGORY_STYLES.descriptory;

  return (
    <button
      onClick={() => navigate(`/tags/${tag.id}`)}
      className="group flex flex-col overflow-hidden rounded-xl border border-slate-800 bg-surface-container text-left transition-all hover:border-slate-700 hover:shadow-lg"
      style={
        style.glow
          ? { ["--glow" as string]: style.glow, boxShadow: "none" }
          : undefined
      }
      onMouseEnter={(e) => {
        if (style.glow)
          (e.currentTarget as HTMLElement).style.boxShadow =
            `0 0 24px ${style.glow}`;
      }}
      onMouseLeave={(e) => {
        (e.currentTarget as HTMLElement).style.boxShadow = "none";
      }}
    >
      <div className="relative aspect-video w-full overflow-hidden bg-surface-container-low">
        {tag.thumbnailPath ? (
          <img
            src={toDisplaySrc(tag.thumbnailPath)}
            alt={tag.name}
            className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center">
            <Icon name="sell" className="text-[40px] text-slate-700" />
          </div>
        )}
        <div className="absolute bottom-2 right-2 rounded-full border border-slate-700/60 bg-black/60 px-2 py-0.5 font-mono text-[10px] text-slate-300 backdrop-blur-sm">
          {wallpaperCount} {wallpaperCount === 1 ? "wallpaper" : "wallpapers"}
        </div>
      </div>

      <div className="flex flex-col gap-1.5 p-3">
        <span
          className={`self-start rounded-full border px-2 py-0.5 text-[9px] font-bold uppercase tracking-widest ${style.badge}`}
        >
          {CATEGORY_LABELS[tag.category.type] ?? tag.category.type}
        </span>
        <p className="font-semibold text-on-surface">{tag.name}</p>
        {tag.customDescription && (
          <p className="line-clamp-2 text-[11px] leading-relaxed text-slate-500">
            {tag.customDescription}
          </p>
        )}
        {tag.category.type === "fictionalCharacter" &&
          tag.category.franchise && (
            <p className="flex items-center gap-1 text-[10px] text-slate-600">
              <Icon name="movie" className="text-[12px]" />
              {tag.category.franchise}
            </p>
          )}
        {tag.category.type === "artist" && tag.category.originPlatform && (
          <p className="flex items-center gap-1 text-[10px] text-slate-600">
            <Icon name="hub" className="text-[12px]" />
            {tag.category.originPlatform}
          </p>
        )}
      </div>
    </button>
  );
}

export function TagsPage() {
  const { databaseState, upsertTag } = useWallpaperIndex();
  const tags = databaseState.tags;
  const tagWallpaperCount = (tagId: string) =>
    databaseState.tagAssignments.filter((a) => a.tagId === tagId).length;

  const [activeFilter, setActiveFilter] = useState<CategoryFilter>("all");
  const [search, setSearch] = useState("");
  const [editorOpen, setEditorOpen] = useState(false);

  const filtered = useMemo(() => {
    let result = tags;
    if (activeFilter !== "all")
      result = result.filter((t) => t.category.type === activeFilter);
    if (search.trim()) {
      result = result.filter(
        (t) =>
          t.name.toLowerCase().includes(search.toLowerCase()) ||
          t.customDescription?.toLowerCase().includes(search.toLowerCase()),
      );
    }
    return result;
  }, [tags, activeFilter, search]);

  function handleCreate(tag: TagDefinition) {
    upsertTag(tag);
    setEditorOpen(false);
    if (tag.category.type !== "descriptory") {
      setActiveFilter(tag.category.type);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-on-surface">Tag Library</h1>
          <p className="mt-1 text-xs text-slate-500">
            {tags.length} tags across 3 categories
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="relative">
            <Icon
              name="search"
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[16px] text-slate-500"
            />
            <input
              type="text"
              placeholder="Search tags…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-52 rounded-lg border border-slate-800 bg-surface-container py-1.5 pl-8 pr-3 text-xs text-on-surface placeholder:text-slate-600 focus:border-primary-container/60 focus:outline-none"
            />
          </div>

          <button
            type="button"
            onClick={() => setEditorOpen(true)}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-primary-container px-3.5 py-2 text-[11px] font-bold uppercase tracking-wider text-white shadow-[0_0_12px_rgba(19,91,236,0.3)] transition-all hover:brightness-110"
          >
            <Icon name="add" className="text-[16px]" />
            Create New Tag
          </button>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {FILTERS.map(({ id, label, icon }) => (
          <button
            key={id}
            onClick={() => setActiveFilter(id)}
            className={`flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[11px] font-semibold transition-all ${
              activeFilter === id
                ? "border-primary-container bg-primary-container/15 text-primary"
                : "border-slate-800 text-slate-500 hover:border-slate-700 hover:text-slate-300"
            }`}
          >
            <Icon name={icon} className="text-[14px]" />
            {label}
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-24 text-center">
          <Icon name="sell" className="mb-4 text-[40px] text-slate-700" />
          <p className="text-sm text-slate-500">No tags match your search.</p>
          <button
            type="button"
            onClick={() => setEditorOpen(true)}
            className="mt-4 rounded border border-slate-800 px-4 py-1.5 text-xs text-slate-400 hover:text-white"
          >
            Create New Tag
          </button>
        </div>
      ) : (
        <div
          className="grid gap-4"
          style={{
            gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))",
          }}
        >
          {filtered.map((tag) => (
            <TagCard
              key={tag.id}
              tag={tag}
              wallpaperCount={tagWallpaperCount(tag.id)}
            />
          ))}
        </div>
      )}

      <TagEditorModal
        open={editorOpen}
        onClose={() => setEditorOpen(false)}
        onSave={handleCreate}
      />
    </div>
  );
}
