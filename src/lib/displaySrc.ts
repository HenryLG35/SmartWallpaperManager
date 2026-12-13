import { convertFileSrc, isTauri } from "@tauri-apps/api/core";
import type { Wallpaper } from "@/types";

const LOCAL_PATH_RE = /^[a-zA-Z]:[/\\]|^\//;

const VAULT_FILE_RE = /(?:^|[/\\])vault[/\\]([^/\\]+)$/i;

/**
 * Vault originals use the decrypting vault-img handler. Thumbnails use
 * the asset protocol. Let Tauri build the platform-specific URL for both.
 */
export function toDisplaySrc(pathOrUrl: string): string {
  if (!LOCAL_PATH_RE.test(pathOrUrl)) {
    return pathOrUrl;
  }

  if (isTauri()) {
    const vaultFile = pathOrUrl.match(VAULT_FILE_RE)?.[1];
    if (vaultFile) {
      return convertFileSrc(vaultFile, "vault-img");
    }
    return convertFileSrc(pathOrUrl);
  }

  return pathOrUrl;
}

/** Returns true if the string looks like a local file-system path. */
export function isLocalPath(pathOrUrl: string): boolean {
  return LOCAL_PATH_RE.test(pathOrUrl);
}

/**
 * Grid / list tile source: plaintext `.thumbnails/{hash}.png` when the
 * mapper has one, otherwise an empty preview. Always run through `toDisplaySrc`.
 */
export function wallpaperGridSrc(wallpaper: Wallpaper): string {
  return wallpaper.variants?.[0]?.thumbnailUrl || "";
}

/**
 * Full-resolution original. WallpaperDetail, TheaterMode, and
 * `set_active_wallpaper` must use this so they hit `vault-img`, not the
 * 400px PNG.
 */
export function wallpaperFullSrc(wallpaper: Wallpaper): string {
  return wallpaper.mainImageUrl;
}
