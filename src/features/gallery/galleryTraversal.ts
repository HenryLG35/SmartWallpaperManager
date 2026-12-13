/** Router state keeps detail and theater navigation in the filtered gallery order. */
export interface GalleryTraversalState {
  /** Ordered wallpaper ids for the active filtered / searched set. */
  ids: string[];
  /** Label shown in the status pill (default: "Filtered Set"). */
  setLabel?: string;
}

export interface GalleryLocationState {
  galleryTraversal?: GalleryTraversalState;
}

/** Build location state from the current gallery (or sub-gallery) list. */
export function buildGalleryTraversal(
  items: { id: string }[],
  setLabel = "Filtered Set",
): GalleryTraversalState {
  return {
    ids: items.map((item) => item.id),
    setLabel,
  };
}

export function readGalleryTraversal(
  state: unknown,
): GalleryTraversalState | undefined {
  if (!state || typeof state !== "object") return undefined;
  const traversal = (state as GalleryLocationState).galleryTraversal;
  if (
    !traversal ||
    !Array.isArray(traversal.ids) ||
    traversal.ids.length === 0
  ) {
    return undefined;
  }
  return {
    ids: traversal.ids.filter((id): id is string => typeof id === "string"),
    setLabel: traversal.setLabel,
  };
}
