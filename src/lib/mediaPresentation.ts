import type { Wallpaper, WallpaperVariant } from "@/types";

/** A view-only Original exists even if legacy/runtime variant data is malformed. */
export function detailVariants(wallpaper: Wallpaper): WallpaperVariant[] {
  const variants = Array.isArray(wallpaper.variants)
    ? wallpaper.variants.filter(
        (v): v is WallpaperVariant =>
          v != null &&
          typeof v === "object" &&
          [v.id, v.label, v.thumbnailUrl, v.resolution, v.fileSize].every(
            (x) => typeof x === "string",
          ) &&
          v.id.length > 0 &&
          v.label.length > 0,
      )
    : [];
  return variants.length
    ? variants
    : [
        {
          id: "original",
          label: "Original",
          thumbnailUrl: "",
          resolution: wallpaper.resolution ?? "\u2014",
          fileSize: wallpaper.fileSize ?? "\u2014",
        },
      ];
}

export function mediaDateTime(value: string | null | undefined): number {
  const time = value ? Date.parse(value) : NaN;
  return Number.isFinite(time) ? time : 0;
}

export function formatMediaDate(value: string | null | undefined): string {
  if (!value || !Number.isFinite(Date.parse(value))) return "\u2014";
  return new Date(
    /^\d{4}-\d{2}-\d{2}$/.test(value) ? value + "T00:00:00" : value,
  ).toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}
