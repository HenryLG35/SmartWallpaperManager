import { useEffect, useMemo, useState } from "react";
import { Icon } from "@/components/ui/Icon";
import type { CollectionSeries, TagDefinition } from "@/types";

export type BulkActionKind = "tags" | "rating" | "collection" | "delete";

export interface BulkTagsPayload {
  kind: "tags";
  tagIds: string[];
  tagNames: string[];
}

export interface BulkRatingPayload {
  kind: "rating";
  rating: number;
}

export interface BulkCollectionPayload {
  kind: "collection";
  collectionTagId: string;
  collectionName: string;
  chapterId: string;
}

export interface BulkDeletePayload {
  kind: "delete";
}

export type BulkActionPayload =
  | BulkTagsPayload
  | BulkRatingPayload
  | BulkCollectionPayload
  | BulkDeletePayload;

interface BulkActionModalProps {
  open: boolean;
  action: BulkActionKind | null;
  selectedCount: number;
  availableTags: TagDefinition[];
  collections: CollectionSeries[];
  onClose: () => void;
  onSubmit: (payload: BulkActionPayload) => void;
}

const ACTION_META: Record<
  BulkActionKind,
  { title: string; icon: string; confirmLabel: string }
> = {
  tags: {
    title: "Add Tags",
    icon: "label",
    confirmLabel: "Apply Tags",
  },
  rating: {
    title: "Set Rating",
    icon: "star",
    confirmLabel: "Set Rating",
  },
  collection: {
    title: "Assign to Collection",
    icon: "menu_book",
    confirmLabel: "Assign",
  },
  delete: {
    title: "Remove Selected",
    icon: "delete",
    confirmLabel: "Remove from library",
  },
};

/**
 * Batch edit dialog for gallery (and reuse for staging) multi-select actions.
 */
export function BulkActionModal({
  open,
  action,
  selectedCount,
  availableTags,
  collections,
  onClose,
  onSubmit,
}: BulkActionModalProps) {
  const [pickedTagIds, setPickedTagIds] = useState<string[]>([]);
  const [tagQuery, setTagQuery] = useState("");
  const [rating, setRating] = useState(4);
  const [collectionId, setCollectionId] = useState("");
  const [chapterId, setChapterId] = useState("ch_01");

  useEffect(() => {
    if (!open || !action) return;
    setPickedTagIds([]);
    setTagQuery("");
    setRating(4);
    setCollectionId(collections[0]?.tagId ?? "");
    setChapterId("ch_01");
  }, [open, action, collections]);

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const filteredTags = useMemo(() => {
    const q = tagQuery.trim().toLowerCase();
    if (!q) return availableTags.slice(0, 40);
    return availableTags
      .filter((t) => t.name.toLowerCase().includes(q))
      .slice(0, 40);
  }, [availableTags, tagQuery]);

  if (!open || !action) return null;

  const meta = ACTION_META[action];

  function toggleTag(id: string) {
    setPickedTagIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  }

  function handleConfirm() {
    if (action === "tags") {
      if (pickedTagIds.length === 0) return;
      const tagNames = pickedTagIds
        .map((id) => availableTags.find((t) => t.id === id)?.name)
        .filter((n): n is string => Boolean(n));
      onSubmit({ kind: "tags", tagIds: pickedTagIds, tagNames });
      return;
    }
    if (action === "rating") {
      onSubmit({ kind: "rating", rating });
      return;
    }
    if (action === "collection") {
      if (!collectionId) return;
      const col = collections.find((c) => c.tagId === collectionId);
      onSubmit({
        kind: "collection",
        collectionTagId: collectionId,
        collectionName: col?.tagName ?? collectionId,
        chapterId: chapterId.trim() || "ch_01",
      });
      return;
    }
    onSubmit({ kind: "delete" });
  }

  const canConfirm =
    action === "delete" ||
    action === "rating" ||
    (action === "tags" && pickedTagIds.length > 0) ||
    (action === "collection" && Boolean(collectionId));

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4">
      <button
        type="button"
        aria-label="Close bulk action modal"
        className="absolute inset-0 bg-black/70 backdrop-blur-sm"
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        className="relative z-10 flex w-full max-w-md flex-col overflow-hidden rounded-xl border border-slate-800 bg-surface-container shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
          <div className="flex items-center gap-2">
            <Icon name={meta.icon} className="text-[20px] text-primary" />
            <div>
              <h2 className="text-sm font-bold text-on-surface">
                {meta.title}
              </h2>
              <p className="text-[10px] text-slate-500">
                {selectedCount} item{selectedCount === 1 ? "" : "s"} selected
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded border border-slate-800 p-1 text-slate-500 hover:text-white"
          >
            <Icon name="close" className="text-[18px]" />
          </button>
        </div>

        <div className="space-y-4 px-5 py-5">
          {action === "tags" && (
            <>
              <input
                value={tagQuery}
                onChange={(e) => setTagQuery(e.target.value)}
                placeholder="Filter taxonomy tags…"
                className="w-full rounded-lg border border-slate-800 bg-surface-container-high px-3 py-2 text-xs text-on-surface placeholder:text-slate-600 focus:border-primary-container/60 focus:outline-none"
              />
              <div className="max-h-52 space-y-1 overflow-y-auto rounded-lg border border-slate-800 p-2">
                {filteredTags.map((tag) => {
                  const on = pickedTagIds.includes(tag.id);
                  return (
                    <button
                      key={tag.id}
                      type="button"
                      onClick={() => toggleTag(tag.id)}
                      className={`flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-xs transition-colors ${
                        on
                          ? "bg-primary-container/20 text-primary"
                          : "text-slate-300 hover:bg-slate-900"
                      }`}
                    >
                      <span
                        className={`flex h-4 w-4 items-center justify-center rounded border ${
                          on
                            ? "border-primary-container bg-primary-container text-white"
                            : "border-slate-600"
                        }`}
                      >
                        {on && <Icon name="check" className="text-[12px]" />}
                      </span>
                      <span className="truncate font-medium">{tag.name}</span>
                      <span className="ml-auto font-mono text-[9px] uppercase text-slate-600">
                        {tag.category.type}
                      </span>
                    </button>
                  );
                })}
                {filteredTags.length === 0 && (
                  <p className="py-6 text-center text-[11px] text-slate-600">
                    No tags match.
                  </p>
                )}
              </div>
              {pickedTagIds.length > 0 && (
                <p className="font-mono text-[10px] text-slate-500">
                  {pickedTagIds.length} tag
                  {pickedTagIds.length === 1 ? "" : "s"} selected
                </p>
              )}
            </>
          )}

          {action === "rating" && (
            <div>
              <p className="mb-3 text-[11px] text-slate-500">
                Apply a 1–5 star rating to every selected wallpaper.
              </p>
              <div className="flex gap-2">
                {[1, 2, 3, 4, 5].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setRating(n)}
                    className={`flex h-10 flex-1 items-center justify-center rounded-lg border text-sm font-bold transition-colors ${
                      rating === n
                        ? "border-amber-500/50 bg-amber-900/20 text-amber-400"
                        : "border-slate-800 bg-surface-container-high text-slate-500 hover:text-slate-300"
                    }`}
                  >
                    {n}
                  </button>
                ))}
              </div>
            </div>
          )}

          {action === "collection" && (
            <div className="space-y-3">
              {collections.length === 0 ? (
                <p className="text-xs text-slate-500">
                  Choose a collection tag and chapter in the Inbox first.
                </p>
              ) : (
                <>
                  <div>
                    <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-widest text-slate-500">
                      Series collection
                    </label>
                    <select
                      value={collectionId}
                      onChange={(e) => setCollectionId(e.target.value)}
                      className="w-full appearance-none rounded-lg border border-slate-800 bg-surface-container-high px-3 py-2.5 text-xs text-on-surface focus:border-primary-container/60 focus:outline-none"
                    >
                      {collections.map((c) => (
                        <option key={c.tagId} value={c.tagId}>
                          {c.tagName} ({c.totalPages} pages)
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-widest text-slate-500">
                      Chapter id
                    </label>
                    <input
                      value={chapterId}
                      onChange={(e) => setChapterId(e.target.value)}
                      placeholder="ch_01"
                      className="w-full rounded-lg border border-slate-800 bg-surface-container-high px-3 py-2 text-xs font-mono text-on-surface focus:border-primary-container/60 focus:outline-none"
                    />
                  </div>
                </>
              )}
            </div>
          )}

          {action === "delete" && (
            <div className="rounded-lg border border-red-900/50 bg-red-950/20 px-3 py-3 text-xs text-red-300/90">
              This removes {selectedCount} wallpaper
              {selectedCount === 1 ? "" : "s"} and their tag assignments from
              the library. Source files and stored copies are retained. This
              preview cannot restore items or reimport the same content.
            </div>
          )}
        </div>

        <div className="flex justify-end gap-2 border-t border-slate-800 px-5 py-4">
          <button
            type="button"
            onClick={onClose}
            className="rounded border border-slate-700 px-4 py-2 text-[11px] font-bold uppercase tracking-widest text-slate-400 hover:text-on-surface"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!canConfirm}
            onClick={handleConfirm}
            className={`rounded px-4 py-2 text-[11px] font-bold uppercase tracking-widest text-white transition-all disabled:cursor-not-allowed disabled:opacity-40 ${
              action === "delete"
                ? "bg-red-700 hover:bg-red-600"
                : "bg-primary-container hover:brightness-110"
            }`}
          >
            {meta.confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
