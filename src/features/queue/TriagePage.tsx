import { formatMediaDate } from "@/lib/mediaPresentation";
import { isVideoMedia } from "@/lib/mediaKind";
import { inboxKey, isControl, isMediaControl } from "./inboxKeys";
import { TagSuggestions } from "./TagSuggestions";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { toDisplaySrc, wallpaperFullSrc } from "@/lib/displaySrc";
import { useContextMenu } from "@/hooks/useContextMenu";
import { useDashboardState } from "@/hooks/useDashboardState";
import { useTriageQueue } from "@/hooks/useTriageQueue";
import type { Wallpaper, WallpaperTagAssignment } from "@/types";

export function TriagePage() {
  const { pushLog } = useDashboardState();
  const { openContextMenu } = useContextMenu();
  const { inbox, count, databaseState, setDatabaseState } = useTriageQueue();

  const [cursor, setCursor] = useState(0);
  const [pickedTagIds, setPickedTagIds] = useState<string[]>([]);
  const [tagQuery, setTagQuery] = useState("");
  const [rating, setRating] = useState<number | null>(null);
  const [collectionId, setCollectionId] = useState("");
  const [chapterId, setChapterId] = useState("ch_01");
  const [removeId, setRemoveId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const pending = useRef(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const inboxRoot = useRef<HTMLDivElement>(null);

  const current: Wallpaper | null =
    count === 0 ? null : (inbox[Math.min(cursor, count - 1)] ?? null);

  const confirmDelete = !!current && removeId === current.id;
  useEffect(() => {
    const modal = dialog.current;
    if (!modal || !confirmDelete) return;
    modal.showModal();
    modal.focus();
    return () => modal.close();
  }, [confirmDelete]);

  /* Keep cursor in range when inbox shrinks. */
  useEffect(() => {
    if (count === 0) {
      setCursor(0);
      return;
    }
    setCursor((c) => Math.min(c, count - 1));
  }, [count]);

  /* Reset form when the active wallpaper identity changes. */
  useEffect(() => {
    if (!current) return;
    setPickedTagIds([]);
    setTagQuery("");
    setRating(current.rating ?? null);
    setCollectionId("");
    setChapterId("ch_01");
    setRemoveId(null);
  }, [current?.id]);

  const filteredTags = useMemo(() => {
    const q = tagQuery.trim().toLowerCase();
    const tags = databaseState.tags;
    if (!q) return tags.slice(0, 24);
    return tags.filter((t) => t.name.toLowerCase().includes(q)).slice(0, 24);
  }, [databaseState.tags, tagQuery]);

  const toggleTag = useCallback((id: string) => {
    setPickedTagIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  }, []);

  const saveAndAdvance = useCallback(async () => {
    if (!current || pending.current || confirmDelete) return;
    pending.current = true;
    setSaving(true);

    const tagNames = pickedTagIds
      .map((id) => databaseState.tags.find((t) => t.id === id)?.name)
      .filter((n): n is string => Boolean(n));

    const wallpaperId = current.id;

    try {
      await setDatabaseState(
        (prev) => {
          const wallpapers = prev.wallpapers.map((w) => {
            if (w.id !== wallpaperId) return w;
            const nextTags = new Set([...w.tags, ...tagNames]);
            const col = collectionId
              ? prev.tags.find((t) => t.id === collectionId)
              : undefined;
            if (col) nextTags.add(col.name);
            return {
              ...w,
              tags: Array.from(nextTags),
              rating: rating ?? w.rating,
              needsReview: false,
            };
          });

          let assignments = [...prev.tagAssignments];

          pickedTagIds.forEach((tagId) => {
            const exists = assignments.some(
              (a) => a.wallpaperId === wallpaperId && a.tagId === tagId,
            );
            if (exists) return;
            const row: WallpaperTagAssignment = {
              wallpaperId,
              tagId,
              isAiGenerated: false,
              isOfficialMedia: false,
              subDistributionType: "none",
            };
            assignments = [...assignments, row];
          });

          if (collectionId) {
            const existingIdx = assignments.findIndex(
              (a) => a.wallpaperId === wallpaperId && a.tagId === collectionId,
            );
            const row: WallpaperTagAssignment = {
              wallpaperId,
              tagId: collectionId,
              isAiGenerated: false,
              isOfficialMedia: false,
              subDistributionType: "none",
              sourceChapter: chapterId.trim() || "ch_01",
              pageNumber: null,
            };
            if (existingIdx >= 0) {
              assignments[existingIdx] = {
                ...assignments[existingIdx],
                sourceChapter: row.sourceChapter,
              };
            } else {
              assignments = [...assignments, row];
            }
          }

          return { ...prev, wallpapers, tagAssignments: assignments };
        },
        { silent: true, reviewedIds: [wallpaperId] },
      );
    } catch {
      return;
    } finally {
      pending.current = false;
      setSaving(false);
    }

    pushLog(
      "SYNC",
      `[Triage]: Saved "${current.title}"` +
        (tagNames.length ? ` · ${tagNames.length} tag(s)` : "") +
        (rating != null ? ` · ★${rating}` : "") +
        " — advanced inbox",
    );
  }, [
    current,
    pickedTagIds,
    databaseState.tags,
    setDatabaseState,
    collectionId,
    chapterId,
    rating,
    pushLog,
    confirmDelete,
  ]);

  const deleteCurrent = useCallback(async () => {
    if (!current || pending.current || !confirmDelete) return;
    pending.current = true;
    setSaving(true);
    const title = current.title;
    const id = current.id;
    try {
      await setDatabaseState(
        (prev) => ({
          ...prev,
          wallpapers: prev.wallpapers.filter((w) => w.id !== id),
          tagAssignments: prev.tagAssignments.filter(
            (a) => a.wallpaperId !== id,
          ),
        }),
        { silent: true },
      );
    } catch {
      return;
    } finally {
      pending.current = false;
      setSaving(false);
    }
    pushLog("SYNC", `[Triage]: Removed "${title}" from library`);
    setRemoveId(null);
  }, [current, setDatabaseState, pushLog, confirmDelete]);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (
        !current ||
        confirmDelete ||
        document.querySelector('dialog[open], [role="dialog"], [role="menu"]')
      )
        return;
      const inside =
        event.target === document.body ||
        (event.target instanceof Node &&
          inboxRoot.current?.contains(event.target));
      const action = inboxKey(
        event,
        inside ? "inbox" : "outside",
        isControl(event.target),
        pending.current,
      );
      if (!action) return;
      event.preventDefault();
      if (action === "approve") void saveAndAdvance();
      else if (action === "ask") setRemoveId(current.id);
      else if (typeof action === "number") setRating(action);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [current, confirmDelete, saveAndAdvance]);

  if (count === 0 || !current) {
    return (
      <div
        className="flex -m-6 flex-col items-center justify-center"
        style={{ minHeight: "calc(100vh - 64px)", background: "#0c0e16" }}
      >
        <div className="flex h-24 w-24 items-center justify-center rounded-full border border-emerald-800/40 bg-emerald-950/30 text-emerald-400">
          <Icon name="verified" className="text-[48px]" />
        </div>
        <h1 className="mt-6 text-2xl font-bold tracking-tight text-white">
          Inbox Zero
        </h1>
        <p className="mt-2 max-w-md text-center text-sm text-slate-500">
          No visible items need review. Import files to add them here.
        </p>
        <div className="mt-8 flex flex-wrap justify-center gap-2 font-mono text-[10px] uppercase tracking-widest text-slate-600">
          <span className="rounded border border-slate-800 px-3 py-1.5">
            Enter · Save
          </span>
          <span className="rounded border border-slate-800 px-3 py-1.5">
            1–5 · Rate
          </span>
          <span className="rounded border border-slate-800 px-3 py-1.5">
            ⌫ · Remove
          </span>
        </div>
      </div>
    );
  }

  const position = Math.min(cursor, count - 1) + 1;
  const previewSrc = toDisplaySrc(wallpaperFullSrc(current));

  return (
    <>
      <div
        ref={inboxRoot}
        onKeyDown={(e) => {
          if (
            e.repeat &&
            e.key === "Enter" &&
            isControl(e.target) &&
            !isMediaControl(e.target)
          )
            e.preventDefault();
        }}
        className="flex -m-6"
        style={{ minHeight: "calc(100vh - 64px)" }}
      >
        <div
          className="relative flex flex-1 flex-col items-center justify-center overflow-hidden"
          style={{ background: "#020617" }}
        >
          <div className="absolute left-5 top-5 z-20 flex items-center gap-2">
            <span className="rounded-full border border-primary-container/30 bg-primary-container/15 px-3 py-1 font-mono text-[10px] font-bold uppercase tracking-widest text-primary">
              Inbox · {position} / {count}
            </span>
            {current.needsReview && (
              <span className="rounded-full border border-amber-700/40 bg-amber-950/40 px-2.5 py-1 text-[10px] font-bold uppercase tracking-widest text-amber-400">
                Needs review
              </span>
            )}
          </div>

          <div
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                "radial-gradient(ellipse 70% 50% at 50% 45%, rgba(19,91,236,0.12) 0%, transparent 65%)",
            }}
          />

          {isVideoMedia(current.mainImageUrl) ? (
            <video
              className="max-h-[70vh] w-[88%] object-contain"
              src={previewSrc}
              controls
              muted
            />
          ) : (
            <img
              key={current.id}
              src={previewSrc}
              alt={current.title}
              onContextMenu={(e) => {
                e.preventDefault();
                openContextMenu({
                  x: e.clientX,
                  y: e.clientY,
                  wallpaper: current,
                });
              }}
              className="relative z-10 max-h-[78vh] w-[88%] cursor-context-menu rounded-xl border border-white/[0.04] object-contain"
              style={{
                boxShadow:
                  "0 32px 64px -12px rgba(0,0,0,0.95), 0 0 100px -24px rgba(19,91,236,0.2)",
              }}
            />
          )}

          <div className="absolute bottom-5 left-1/2 z-20 flex -translate-x-1/2 items-center gap-2 rounded-full border border-slate-800 bg-black/60 px-4 py-1.5 backdrop-blur-sm">
            <span className="text-[11px] font-semibold text-slate-200">
              {current.title}
            </span>
            <span className="text-slate-700">·</span>
            <span className="font-mono text-[10px] text-slate-500">
              {current.resolution}
            </span>
          </div>
        </div>

        <div
          className="scrollbar-thin scrollbar-thumb-surface-container-highest/50 scrollbar-track-transparent flex w-[min(420px,38%)] shrink-0 flex-col overflow-y-auto border-l border-slate-800/60"
          style={{ background: "#0c0e16" }}
        >
          <div className="flex flex-col gap-5 p-5">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-widest text-slate-500">
                Triage Inbox
              </p>
              <h1 className="mt-1 text-base font-bold leading-snug text-on-surface">
                {current.title}
              </h1>
              <p className="mt-1 font-mono text-[10px] text-slate-600">
                Imported {formatMediaDate(current.dateAdded)} ·{" "}
                {current.fileSize}
              </p>
            </div>

            {/* Rating */}
            <div>
              <p className="mb-2 text-[10px] font-bold uppercase tracking-widest text-slate-500">
                Rating · keys 1–5
              </p>
              <div className="flex gap-1.5">
                {[1, 2, 3, 4, 5].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setRating(n)}
                    className={`flex h-9 flex-1 items-center justify-center rounded-lg border text-sm font-bold transition-colors ${
                      rating === n
                        ? "border-amber-500/50 bg-amber-900/25 text-amber-400"
                        : "border-slate-800 bg-surface-container text-slate-500 hover:text-slate-300"
                    }`}
                  >
                    {n}
                  </button>
                ))}
              </div>
            </div>

            {/* Tags */}
            <div>
              <p className="mb-2 text-[10px] font-bold uppercase tracking-widest text-slate-500">
                Tags
              </p>
              <input
                value={tagQuery}
                onChange={(e) => setTagQuery(e.target.value)}
                placeholder="Filter taxonomy…"
                className="mb-2 w-full rounded-lg border border-slate-800 bg-surface-container-high px-3 py-2 text-xs text-on-surface placeholder:text-slate-600 focus:border-primary-container/60 focus:outline-none"
              />
              <div className="flex max-h-36 flex-wrap gap-1.5 overflow-y-auto">
                {filteredTags.map((tag) => {
                  const saved = current.tags.includes(tag.name);
                  const on = saved || pickedTagIds.includes(tag.id);
                  return (
                    <button
                      key={tag.id}
                      type="button"
                      disabled={saved}
                      onClick={() => toggleTag(tag.id)}
                      className={`rounded-full border px-2.5 py-1 text-[10px] font-medium transition-colors ${
                        on
                          ? "border-primary-container/40 bg-primary-container/20 text-primary"
                          : "border-slate-800 bg-surface-container text-slate-400 hover:text-slate-200"
                      }`}
                    >
                      {saved ? "✓ " : ""}
                      {tag.name}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Collection */}
            <div>
              <p className="mb-2 text-[10px] font-bold uppercase tracking-widest text-slate-500">
                Collection (optional)
              </p>
              <select
                value={collectionId}
                onChange={(e) => setCollectionId(e.target.value)}
                className="mb-2 w-full appearance-none rounded-lg border border-slate-800 bg-surface-container-high px-3 py-2.5 text-xs text-on-surface focus:border-primary-container/60 focus:outline-none"
              >
                <option value="">— None —</option>
                {databaseState.tags.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              {collectionId && (
                <input
                  value={chapterId}
                  onChange={(e) => setChapterId(e.target.value)}
                  placeholder="ch_01"
                  className="w-full rounded-lg border border-slate-800 bg-surface-container-high px-3 py-2 font-mono text-xs text-on-surface focus:border-primary-container/60 focus:outline-none"
                />
              )}
            </div>

            <TagSuggestions key={current.id} wallpaperId={current.id} />
            {/* Actions */}
            <div className="flex flex-col gap-2 border-t border-slate-800 pt-4">
              <button
                type="button"
                disabled={saving}
                onClick={saveAndAdvance}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-primary-container py-3 text-xs font-bold uppercase tracking-widest text-white shadow-[0_0_16px_rgba(19,91,236,0.3)] hover:brightness-110"
              >
                <Icon name="check" className="text-[18px]" />
                Approve &amp; Next
                <span className="ml-1 font-mono text-[9px] text-white/50">
                  Enter
                </span>
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => setRemoveId(current.id)}
                className="flex w-full items-center justify-center gap-2 rounded-lg border border-red-900/40 py-2.5 text-xs font-bold uppercase tracking-widest text-red-400 hover:bg-red-950/30"
              >
                <Icon name="delete" className="text-[16px]" />
                Remove
                <span className="ml-1 font-mono text-[9px] text-red-400/50">
                  ⌫
                </span>
              </button>
            </div>

            <p className="font-mono text-[9px] leading-relaxed text-slate-600">
              Outside controls, Enter approves even with zero tags (clears
              needs-review).
            </p>
          </div>
        </div>
      </div>

      {/* Delete confirm */}
      {confirmDelete && (
        <dialog
          ref={dialog}
          aria-label="Remove from library"
          className="m-auto bg-transparent backdrop:bg-black/70"
          onCancel={(event) => {
            event.preventDefault();
            if (!pending.current) setRemoveId(null);
          }}
          onKeyDown={(event) => {
            if (event.repeat && event.key === "Enter") event.preventDefault();
            const action = inboxKey(
              event.nativeEvent,
              "dialog",
              isControl(event.target),
              pending.current,
            );
            if (!action) return;
            event.preventDefault();
            if (action === "cancel") setRemoveId(null);
            if (action === "confirm") void deleteCurrent();
          }}
        >
          <div className="relative z-10 w-full max-w-sm rounded-xl border border-red-900/40 bg-surface-container p-5 shadow-2xl">
            <div className="mb-3 flex items-center gap-2 text-red-400">
              <Icon name="warning" className="text-[22px]" />
              <h2 className="text-sm font-bold text-on-surface">
                Remove from library?
              </h2>
            </div>
            <p className="text-xs text-slate-400">
              Remove <span className="text-slate-200">“{current.title}”</span>{" "}
              and its assignments? Stored media is retained. This preview cannot
              restore the item or reimport the same content.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                disabled={saving}
                onClick={() => setRemoveId(null)}
                className="rounded border border-slate-700 px-3 py-1.5 text-[10px] font-bold uppercase tracking-widest text-slate-400"
              >
                Cancel · Esc
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={deleteCurrent}
                className="rounded bg-red-700 px-3 py-1.5 text-[10px] font-bold uppercase tracking-widest text-white hover:bg-red-600"
              >
                Remove · Enter
              </button>
            </div>
          </div>
        </dialog>
      )}
    </>
  );
}
