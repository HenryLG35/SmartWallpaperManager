import { useState } from "react";
import type { TagCategory, TagDefinition } from "@/types";

interface TagEditorModalProps {
  open: boolean;
  initialTag?: TagDefinition | null;
  onClose: () => void;
  onSave: (tag: TagDefinition) => void;
}

export function TagEditorModal({
  open,
  initialTag: tag,
  onClose,
  onSave,
}: TagEditorModalProps) {
  const [kind, setKind] = useState<TagCategory["type"]>(
    tag?.category.type ?? "descriptory",
  );
  if (!open) return null;
  const input =
    "block w-full rounded border border-slate-700 bg-surface-container-low p-2";
  const c = tag?.category;
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/70">
      <form
        role="dialog"
        aria-label="Tag editor"
        className="max-h-[90vh] w-96 space-y-4 overflow-auto rounded-xl bg-surface-container p-6 text-sm"
        onSubmit={(event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          const value = (key: string) =>
            String(data.get(key) ?? "").trim() || null;
          const name = value("name");
          if (!name) return;
          const category: TagCategory =
            kind === "artist"
              ? {
                  type: kind,
                  originPlatform: value("platform"),
                  profileUrl: null,
                }
              : kind === "fictionalCharacter"
                ? {
                    type: kind,
                    franchise: value("franchise"),
                    company: value("company"),
                  }
                : { type: kind };
          onSave({
            id: tag?.id ?? crypto.randomUUID(),
            name,
            category,
            customDescription: value("description"),
            thumbnailPath: null,
            isSensitive: data.has("sensitive"),
          });
        }}
      >
        <h2 className="text-lg font-bold">{tag ? "Edit tag" : "New tag"}</h2>
        <label className="block">
          Name
          <input
            className={input}
            required
            name="name"
            defaultValue={tag?.name}
          />
        </label>
        <select
          aria-label="Category"
          className={input}
          value={kind}
          onChange={(e) => setKind(e.target.value as TagCategory["type"])}
        >
          <option value="descriptory">Descriptive</option>
          <option value="artist">Artist</option>
          <option value="fictionalCharacter">Character</option>
        </select>
        {kind === "artist" && (
          <input
            className={input}
            name="platform"
            placeholder="Platform"
            defaultValue={c?.type === "artist" ? (c.originPlatform ?? "") : ""}
          />
        )}
        {kind === "fictionalCharacter" && (
          <>
            <input
              className={input}
              name="franchise"
              placeholder="Series"
              defaultValue={c?.type === kind ? (c.franchise ?? "") : ""}
            />
            <input
              className={input}
              name="company"
              placeholder="Studio"
              defaultValue={c?.type === kind ? (c.company ?? "") : ""}
            />
          </>
        )}
        <textarea
          name="description"
          className={input}
          placeholder="Description"
          defaultValue={tag?.customDescription ?? ""}
        />
        <label>
          <input
            type="checkbox"
            name="sensitive"
            defaultChecked={tag?.isSensitive ?? false}
          />{" "}
          Sensitive content
        </label>
        <div className="flex justify-end gap-5">
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button className="rounded bg-primary-container px-4 py-2 text-white">
            Save tag
          </button>
        </div>
      </form>
    </div>
  );
}
