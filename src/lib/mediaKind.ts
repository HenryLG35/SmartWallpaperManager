/** Short-clip containers the ingest / tagger / playback paths treat as video. */
const VIDEO_EXTS = ["mp4", "webm", "mov"] as const;

function pathExt(pathOrUrl: string): string {
  const clean = pathOrUrl.split("?")[0].split("#")[0];
  const slash = Math.max(clean.lastIndexOf("/"), clean.lastIndexOf("\\"));
  const name = slash >= 0 ? clean.slice(slash + 1) : clean;
  const dot = name.lastIndexOf(".");
  return dot >= 0 ? name.slice(dot + 1).toLowerCase() : "";
}

/** True when `pathOrUrl` looks like an ingested `.mp4` / `.webm` / `.mov`. */
export function isVideoMedia(pathOrUrl: string): boolean {
  return (VIDEO_EXTS as readonly string[]).includes(pathExt(pathOrUrl));
}
