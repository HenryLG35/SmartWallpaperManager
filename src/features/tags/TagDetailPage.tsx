import { useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Icon } from "@/components/ui/Icon";
import { toDisplaySrc, wallpaperGridSrc } from "@/lib/displaySrc";
import { useWallpaperIndex } from "@/hooks/useWallpaperIndex";
import {
  buildGalleryTraversal,
  type GalleryTraversalState,
} from "@/features/gallery/galleryTraversal";
import type { SubDistributionType, TagDefinition, Wallpaper } from "@/types";
import { TagEditorModal } from "./TagEditorModal";

function CategoryBadge({ type }: { type: string }) {
  const map: Record<string, { cls: string; label: string }> = {
    descriptory: {
      cls: "bg-slate-800/60 text-slate-300 border-slate-700",
      label: "Descriptive",
    },
    artist: {
      cls: "bg-primary-container/15 text-primary border-primary-container/30",
      label: "Artist",
    },
    fictionalCharacter: {
      cls: "bg-[#1a0d3a]/80 text-[#c084fc] border-[#7c3aed]/40",
      label: "Fictional Character",
    },
  };
  const { cls, label } = map[type] ?? map.descriptory;
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-widest ${cls}`}
    >
      {label}
    </span>
  );
}

function WallpaperThumb({
  wallpaper,
  traversal,
  onRemove,
}: {
  wallpaper: Wallpaper;
  traversal?: GalleryTraversalState;
  onRemove?: () => void;
}) {
  return (
    <div className="group relative">
      <Link
        to={`/gallery/${wallpaper.id}`}
        state={traversal ? { galleryTraversal: traversal } : undefined}
        className="block aspect-video overflow-hidden rounded-lg border border-slate-800 bg-surface-container transition-all hover:border-slate-700 hover:shadow-[0_0_16px_rgba(19,91,236,0.2)]"
      >
        <img
          src={toDisplaySrc(wallpaperGridSrc(wallpaper))}
          alt={wallpaper.title}
          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
        />
        <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent px-2 py-1.5 opacity-0 transition-opacity group-hover:opacity-100">
          <p className="truncate text-[10px] font-semibold text-white">
            {wallpaper.title}
          </p>
        </div>
      </Link>
      {onRemove && (
        <button
          type="button"
          onClick={(e) => {
            e.preventDefault();
            onRemove();
          }}
          className="absolute right-1.5 top-1.5 rounded-full border border-slate-700 bg-black/70 p-1 text-slate-400 opacity-0 transition-all hover:border-red-800 hover:text-red-400 group-hover:opacity-100"
          aria-label={`Remove ${wallpaper.title} from tag`}
        >
          <Icon name="close" className="text-[14px]" />
        </button>
      )}
    </div>
  );
}

type FilterKey = "all" | "anime" | "manga" | "generated";

export function TagDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [tab, setTab] = useState<FilterKey>("all");
  const [linkTarget, setLinkTarget] = useState("");
  const [source, setSource] = useState<SubDistributionType>("none");
  const [official, setOfficial] = useState(false);
  const [generated, setGenerated] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);

  const { databaseState, addTagAssignment, removeTagAssignment, upsertTag } =
    useWallpaperIndex();

  const tag = databaseState.tags.find((t) => t.id === id);
  const allAsgs = useMemo(
    () => databaseState.tagAssignments.filter((a) => a.tagId === id),
    [databaseState.tagAssignments, id],
  );

  const unlinkedWallpapers = useMemo(() => {
    if (!id) return [];
    const linked = new Set(allAsgs.map((a) => a.wallpaperId));
    return databaseState.wallpapers.filter((w) => !linked.has(w.id));
  }, [allAsgs, databaseState.wallpapers, id]);

  const filtered = useMemo(() => {
    switch (tab) {
      case "anime":
        return allAsgs.filter(
          (a) => a.isOfficialMedia && a.subDistributionType === "anime",
        );
      case "manga":
        return allAsgs.filter(
          (a) => a.isOfficialMedia && a.subDistributionType === "manga",
        );
      case "generated":
        return allAsgs.filter((a) => a.isAiGenerated);
      default:
        return allAsgs;
    }
  }, [allAsgs, tab]);

  const filteredWallpapers = useMemo(
    () =>
      filtered
        .map((a) =>
          databaseState.wallpapers.find((w) => w.id === a.wallpaperId),
        )
        .filter(Boolean) as Wallpaper[],
    [filtered, databaseState.wallpapers],
  );

  const tagTraversal = useMemo(
    () => buildGalleryTraversal(filteredWallpapers, "Tag Filter"),
    [filteredWallpapers],
  );

  function handleLinkWallpaper() {
    if (!id || !linkTarget) return;
    addTagAssignment({
      wallpaperId: linkTarget,
      tagId: id,
      isAiGenerated: generated,
      isOfficialMedia: official,
      subDistributionType: source,
    });
    setLinkTarget("");
    setSource("none");
    setGenerated(false);
    setOfficial(false);
  }

  function handleSaveTag(next: TagDefinition) {
    upsertTag(next);
    setEditorOpen(false);
  }

  if (!tag) {
    return (
      <div className="flex flex-col items-center justify-center py-32 text-center">
        <Icon name="sell" className="mb-4 text-[48px] text-slate-700" />
        <p className="text-sm font-semibold text-slate-400">Tag not found</p>
        <button
          onClick={() => navigate("/tags")}
          className="mt-4 rounded border border-slate-800 px-4 py-1.5 text-xs text-slate-400 transition-colors hover:text-white"
        >
          Back to Tags
        </button>
      </div>
    );
  }

  const cat = tag.category;

  const tabs: { id: FilterKey; label: string }[] =
    cat.type === "fictionalCharacter"
      ? [
          { id: "all", label: "All" },
          { id: "anime", label: "Official Anime" },
          { id: "manga", label: "Official Manga" },
          { id: "generated", label: "AI generated" },
        ]
      : [{ id: "all", label: "All" }];

  return (
    <div className="-m-6">
      <div
        className="relative border-b border-slate-800/60"
        style={{ background: "#0c0e16" }}
      >
        <div
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              "radial-gradient(ellipse 70% 70% at 15% 50%, rgba(19,91,236,0.10) 0%, transparent 70%)",
          }}
        />
        <div className="relative z-10 flex gap-6 p-8">
          <div className="flex h-32 w-32 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-slate-800 bg-surface-container">
            {tag.thumbnailPath ? (
              <img
                src={toDisplaySrc(tag.thumbnailPath)}
                alt={tag.name}
                className="h-full w-full object-cover"
              />
            ) : (
              <Icon name="sell" className="text-[48px] text-slate-700" />
            )}
          </div>
          <div className="flex flex-col justify-center gap-2">
            <CategoryBadge type={cat.type} />
            <h1 className="text-2xl font-bold text-on-surface">{tag.name}</h1>
            {tag.customDescription && (
              <p className="max-w-lg text-sm text-slate-400">
                {tag.customDescription}
              </p>
            )}
            {cat.type === "artist" && (
              <div className="flex gap-4 text-[11px] text-slate-500">
                {cat.originPlatform && (
                  <span className="flex items-center gap-1">
                    <Icon name="hub" className="text-[13px]" />
                    {cat.originPlatform}
                  </span>
                )}
                {cat.profileUrl && (
                  <a
                    href={cat.profileUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center gap-1 transition-colors hover:text-primary"
                  >
                    <Icon name="open_in_new" className="text-[13px]" />
                    Profile
                  </a>
                )}
              </div>
            )}
            {cat.type === "fictionalCharacter" &&
              (cat.franchise || cat.company) && (
                <div className="flex gap-3 text-[11px] text-slate-500">
                  {cat.franchise && (
                    <span className="flex items-center gap-1">
                      <Icon name="movie" className="text-[13px]" />
                      {cat.franchise}
                    </span>
                  )}
                  {cat.company && (
                    <span className="flex items-center gap-1">
                      <Icon name="business" className="text-[13px]" />
                      {cat.company}
                    </span>
                  )}
                </div>
              )}
          </div>
          <div className="ml-auto flex shrink-0 items-start gap-2">
            <button
              type="button"
              onClick={() => setEditorOpen(true)}
              className="flex items-center gap-2 rounded border border-slate-800 bg-surface-container px-3 py-1.5 text-xs text-slate-400 transition-colors hover:border-primary-container/40 hover:text-primary"
            >
              <Icon name="edit" className="text-[15px]" />
              Edit Tag
            </button>
            <button
              type="button"
              onClick={() => navigate("/tags")}
              className="flex items-center gap-2 rounded border border-slate-800 bg-surface-container px-3 py-1.5 text-xs text-slate-400 transition-colors hover:text-white"
            >
              <Icon name="arrow_back" className="text-[15px]" />
              All Tags
            </button>
          </div>
        </div>
      </div>

      {/* Wallpapers linked to this tag */}
      <div className="px-8 py-6">
        {/* Link wallpaper to this tag */}
        {unlinkedWallpapers.length > 0 && (
          <div className="mb-5 flex flex-wrap items-center gap-2 rounded-lg border border-slate-800 bg-surface-container px-4 py-3">
            <Icon name="link" className="text-[16px] text-primary" />
            <span className="text-[11px] font-semibold text-slate-400">
              Link wallpaper
            </span>
            <select
              value={linkTarget}
              onChange={(e) => setLinkTarget(e.target.value)}
              className="min-w-[180px] flex-1 rounded border border-slate-800 bg-surface-container-high px-3 py-1.5 text-xs text-on-surface focus:border-primary-container/60 focus:outline-none"
            >
              <option value="">Select wallpaper…</option>
              {unlinkedWallpapers.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.title}
                </option>
              ))}
            </select>
            <select
              aria-label="Source"
              value={source}
              onChange={(e) => setSource(e.target.value as SubDistributionType)}
              className="rounded bg-surface-container-high p-2 text-xs"
            >
              <option value="none">Source unspecified</option>
              <option value="screencap">Screen capture</option>
              <option value="videoGame">Video game</option>
              <option value="anime">Anime</option>
              <option value="manga">Manga</option>
              <option value="lightNovel">Light novel</option>
            </select>
            <label className="text-xs">
              <input
                type="checkbox"
                checked={official}
                onChange={(e) => setOfficial(e.target.checked)}
              />{" "}
              Official
            </label>
            <label className="text-xs">
              <input
                type="checkbox"
                checked={generated}
                onChange={(e) => setGenerated(e.target.checked)}
              />{" "}
              AI generated
            </label>
            <button
              type="button"
              onClick={handleLinkWallpaper}
              disabled={!linkTarget}
              className="rounded-full border border-primary-container/40 bg-primary-container/15 px-3 py-1 text-[11px] font-semibold text-primary transition-colors hover:bg-primary-container/25 disabled:cursor-not-allowed disabled:opacity-40"
            >
              Assign
            </button>
          </div>
        )}

        {tabs.length > 1 && (
          <div className="mb-5 flex flex-wrap items-center gap-1">
            {tabs.map((t) => (
              <button
                key={t.id}
                onClick={() => setTab(t.id)}
                className={`rounded-full border px-3 py-1 text-[11px] font-semibold transition-all ${tab === t.id ? "border-primary-container bg-primary-container/15 text-primary" : "border-slate-800 text-slate-500 hover:border-slate-700 hover:text-slate-300"}`}
              >
                {t.label}
              </button>
            ))}
            <span className="ml-2 font-mono text-[10px] text-slate-600">
              {filteredWallpapers.length} results
            </span>
          </div>
        )}

        {filteredWallpapers.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-20 text-center">
            <Icon
              name="image_not_supported"
              className="mb-4 text-[40px] text-slate-700"
            />
            <p className="text-sm text-slate-500">
              No wallpapers match this filter.
            </p>
          </div>
        ) : (
          <div
            className="grid gap-3"
            style={{
              gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))",
            }}
          >
            {filteredWallpapers.map((w) => (
              <WallpaperThumb
                key={w.id}
                wallpaper={w}
                traversal={tagTraversal}
                onRemove={() => removeTagAssignment(w.id, id!)}
              />
            ))}
          </div>
        )}
      </div>

      <TagEditorModal
        open={editorOpen}
        initialTag={tag}
        onClose={() => setEditorOpen(false)}
        onSave={handleSaveTag}
      />
    </div>
  );
}
