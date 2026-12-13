import { useState } from "react";
import { useWallpaperIndex } from "@/hooks/useWallpaperIndex";
import {
  modelStatus,
  acceptTags,
  predict,
  type Suggestion,
} from "@/lib/tauri/media";

interface TagSuggestionsProps {
  wallpaperId: string;
}

export function TagSuggestions({ wallpaperId }: TagSuggestionsProps) {
  const { refreshFromDisk } = useWallpaperIndex();
  const [tags, setTags] = useState<Suggestion[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function run(tag?: Suggestion) {
    setBusy(true);
    try {
      if (tag) {
        await acceptTags(wallpaperId, [tag]);
        setTags((prev) => prev.filter((t) => t !== tag));
        setMessage("Tag saved");
      } else {
        if (!(await modelStatus()).ready)
          throw new Error("Model files are missing. See Import for setup.");
        const result = await predict(wallpaperId);
        setTags([
          ...result.general.map((t) => ({ ...t, kind: "general" as const })),
          ...result.characters.map((t) => ({
            ...t,
            kind: "character" as const,
          })),
        ]);
        setMessage(
          result.isSensitive
            ? "Marked sensitive"
            : "Select suggestions to save them.",
        );
      }
      await refreshFromDisk();
    } catch (error) {
      setMessage(String(error));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="space-y-2 text-xs">
      <button
        disabled={busy}
        onClick={() => void run()}
        className="rounded border border-primary/40 px-3 py-2 text-primary"
      >
        {busy ? "Working…" : "Suggest tags locally"}
      </button>
      <p role="status" className="break-words text-slate-400">
        {message}
      </p>
      <div className="flex flex-wrap gap-2">
        {tags.map((tag) => (
          <button
            key={tag.kind + tag.name}
            disabled={busy}
            className="rounded bg-surface-container-high px-2 py-1 hover:text-primary"
            onClick={() => void run(tag)}
          >
            + {tag.name} · {tag.confidence.toFixed(2)}
          </button>
        ))}
      </div>
    </section>
  );
}
