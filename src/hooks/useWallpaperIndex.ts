/** SQL library snapshot with serialized, focused entity mutations. */
import {
  createContext,
  createElement,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  useRef,
  type ReactNode,
} from "react";
import type {
  CollectionSeries,
  Wallpaper,
  WallpaperIndex,
  TagDefinition,
  WallpaperTagAssignment,
} from "@/types";
import { buildCollections } from "@/features/gallery/collections";
import { isTauri } from "@tauri-apps/api/core";
import { useDashboardState } from "./useDashboardState";
import { visibleIndex } from "@/lib/contentSafety";
import * as tagsApi from "@/lib/tauri/tags";

import {
  createSerialPersistence,
  persistThenPublish,
} from "@/lib/serialPersistence";

export interface WallpaperIndexValue {
  /** The full in-memory index (wallpapers + taxonomy). */
  databaseState: WallpaperIndex;
  /** Replace or update the index; persists to disk + logs SYNC (unless silent). */
  setDatabaseState: (
    updater: WallpaperIndex | ((prev: WallpaperIndex) => WallpaperIndex),
    options?: { silent?: boolean; reviewedIds?: string[] },
  ) => Promise<void>;
  persistenceError: string | null;
  /** Reload the index; failures retain the last good state and block edits. */
  refreshFromDisk: () => Promise<void>;
  /** @deprecated Use `databaseState`. */
  index: WallpaperIndex;
  /** Look up a single wallpaper by id (returns undefined if not found). */
  getWallpaper: (id: string) => Wallpaper | undefined;
  /**
   * Toggle the `isFavorite` flag on a wallpaper.
   * Persists + logs to System Console.
   */
  toggleFavorite: (wallpaperId: string) => Promise<void>;
  /**
   * Upsert a `WallpaperTagAssignment`.
   * If an assignment for the same (wallpaperId, tagId) pair already exists it
   * is replaced; otherwise it is appended.
   */
  addTagAssignment: (assignment: WallpaperTagAssignment) => Promise<void>;
  /** Remove an assignment by (wallpaperId, tagId) pair. */
  removeTagAssignment: (wallpaperId: string, tagId: string) => Promise<void>;
  /** Create or update a `TagDefinition` by id. */
  upsertTag: (tag: TagDefinition) => Promise<void>;
  /** Group assignments with a source chapter by tag. */
  collections: CollectionSeries[];
}

const WallpaperIndexContext = createContext<WallpaperIndexValue | null>(null);

export function WallpaperIndexProvider({ children }: { children: ReactNode }) {
  const { pushLog, isSafeModeEnabled } = useDashboardState();
  const [fullIndex, setIndex] = useState<WallpaperIndex>({
    version: 1,
    wallpapers: [],
    tags: [],
    tagAssignments: [],
  });

  const index = useMemo(
    () => visibleIndex(fullIndex, isSafeModeEnabled),
    [fullIndex, isSafeModeEnabled],
  );
  const current = useRef(fullIndex);
  const loaded = useRef(!isTauri());
  const [persistenceError, setPersistenceError] = useState<string | null>(null);
  const run = useMemo(
    () =>
      createSerialPersistence((error) => {
        const message = String(error);
        setPersistenceError(message);
        pushLog("WARN", `Library operation failed: ${message}`);
      }),
    [pushLog],
  );
  const publish = useCallback((next: WallpaperIndex) => {
    current.current = next;
    setIndex(next);
    setPersistenceError(null);
  }, []);

  const refreshFromDisk = useCallback(
    () =>
      run(async () => {
        if (!isTauri()) return;
        loaded.current = false;
        const persisted = await tagsApi.getWallpaperIndex();
        publish(persisted);
        loaded.current = true;
      }),
    [run, publish],
  );

  useEffect(() => {
    void refreshFromDisk();
  }, [refreshFromDisk]);

  const setDatabaseState = useCallback(
    (
      updater: WallpaperIndex | ((prev: WallpaperIndex) => WallpaperIndex),
      options?: { silent?: boolean; reviewedIds?: string[] },
    ) =>
      run(async () => {
        if (!loaded.current)
          throw new Error(
            "Library is not loaded. Resolve the load error and reload before editing.",
          );
        const next =
          typeof updater === "function" ? updater(current.current) : updater;
        await persistThenPublish(
          next,
          async (value) => {
            if (isTauri())
              await tagsApi.applyLibraryChanges(
                current.current,
                value,
                options?.reviewedIds,
              );
          },
          (value) => {
            if (!isTauri()) publish(value);
          },
        );
        if (isTauri()) publish(await tagsApi.getWallpaperIndex());
        if (!options?.silent) pushLog("SYNC", "Library metadata saved.");
      }),
    [run, publish, pushLog],
  );

  const byId = useMemo(
    () => new Map(index.wallpapers.map((w) => [w.id, w])),
    [index.wallpapers],
  );
  const getWallpaper = useCallback((id: string) => byId.get(id), [byId]);
  const toggleFavorite = useCallback(
    (id: string) =>
      setDatabaseState((prev) => ({
        ...prev,
        wallpapers: prev.wallpapers.map((w) =>
          w.id === id ? { ...w, isFavorite: !w.isFavorite } : w,
        ),
      })),
    [setDatabaseState],
  );
  const addTagAssignment = useCallback(
    (assignment: WallpaperTagAssignment) =>
      setDatabaseState((prev) => ({
        ...prev,
        tagAssignments: [
          ...prev.tagAssignments.filter(
            (a) =>
              !(
                a.wallpaperId === assignment.wallpaperId &&
                a.tagId === assignment.tagId
              ),
          ),
          assignment,
        ],
      })),
    [setDatabaseState],
  );
  const removeTagAssignment = useCallback(
    (wallpaperId: string, tagId: string) =>
      setDatabaseState((prev) => ({
        ...prev,
        tagAssignments: prev.tagAssignments.filter(
          (a) => !(a.wallpaperId === wallpaperId && a.tagId === tagId),
        ),
      })),
    [setDatabaseState],
  );
  const upsertTag = useCallback(
    (tag: TagDefinition) =>
      setDatabaseState((prev) => ({
        ...prev,
        tags: [...prev.tags.filter((t) => t.id !== tag.id), tag],
      })),
    [setDatabaseState],
  );

  const collections = useMemo(() => buildCollections(index), [index]);

  const value = useMemo<WallpaperIndexValue>(
    () => ({
      databaseState: index,
      persistenceError,
      setDatabaseState,
      refreshFromDisk,
      index,
      getWallpaper,
      toggleFavorite,
      addTagAssignment,
      removeTagAssignment,
      upsertTag,
      collections,
    }),
    [
      index,
      persistenceError,
      setDatabaseState,
      refreshFromDisk,
      getWallpaper,
      toggleFavorite,
      addTagAssignment,
      removeTagAssignment,
      upsertTag,
      collections,
    ],
  );

  return createElement(WallpaperIndexContext.Provider, { value }, children);
}

export function useWallpaperIndex(): WallpaperIndexValue {
  const ctx = useContext(WallpaperIndexContext);
  if (!ctx)
    throw new Error(
      "useWallpaperIndex must be used within <WallpaperIndexProvider>",
    );
  return ctx;
}
