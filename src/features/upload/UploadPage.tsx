import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { open } from "@tauri-apps/plugin-dialog";
import { listen } from "@tauri-apps/api/event";
import { useWallpaperIndex } from "@/hooks/useWallpaperIndex";
import { importMedia, modelStatus } from "@/lib/tauri/media";
import { Icon } from "@/components/ui/Icon";

export function UploadPage() {
  const { refreshFromDisk } = useWallpaperIndex();
  const working = useRef(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [model, setModel] = useState("Checking model files…");

  const start = useCallback(
    async (paths: string[], demo = false) => {
      if (working.current) return;
      working.current = true;
      setBusy(true);
      setMessage("Importing into the local library…");
      try {
        const report = await importMedia(paths, demo);
        setMessage(
          [
            report.processed + " processed (including duplicates)",
            report.failed + " failed",
            report.skipped
              ? report.skipped + " protected entries skipped"
              : null,
            report.error,
          ]
            .filter(Boolean)
            .join(" · "),
        );
      } catch (e) {
        setMessage(String(e));
      } finally {
        try {
          await refreshFromDisk();
        } catch (e) {
          setMessage(String(e));
        }
        working.current = false;
        setBusy(false);
      }
    },
    [refreshFromDisk],
  );

  useEffect(() => {
    void modelStatus()
      .then((s) =>
        setModel(
          s.ready
            ? "Model files found. Use Suggest tags locally in the Inbox."
            : "Optional tagging requires model.onnx and selected_tags.csv in %APPDATA%/app.swm.publicpreview/ai_models",
        ),
      )
      .catch((e) => setModel(String(e)));

    const listener = listen<{ paths: string[] }>(
      "tauri://drag-drop",
      (e) => void start(e.payload.paths),
    );

    return () => {
      void listener.then((off) => off()).catch(() => {});
    };
  }, [start]);

  async function browse(directory: boolean) {
    try {
      const files = await open({ directory, multiple: true });
      if (files) await start(Array.isArray(files) ? files : [files]);
    } catch (e) {
      setMessage(String(e));
    }
  }

  const button =
    "rounded-lg border border-slate-700 px-4 py-2 text-sm hover:border-primary disabled:opacity-50";

  return (
    <main className="mx-auto max-w-4xl space-y-6">
      <h1 className="text-2xl font-bold">Import media</h1>
      <section className="space-y-5 rounded-xl border border-dashed border-slate-600 bg-surface-container-low p-10 text-center">
        <Icon name="add_photo_alternate" className="text-[48px] text-primary" />
        <h2 className="text-lg">Drop images or folders here</h2>
        <p className="text-sm text-slate-400">
          JPEG, PNG and WebP. Video previews require FFmpeg on PATH.
        </p>
        <div className="flex flex-wrap justify-center gap-3">
          <button
            className={button + " bg-primary-container text-white"}
            disabled={busy}
            onClick={() => void browse(false)}
          >
            Choose files
          </button>
          <button
            className={button}
            disabled={busy}
            onClick={() => void browse(true)}
          >
            Choose folders
          </button>
          <button
            className={button}
            disabled={busy}
            onClick={() => void start([], true)}
          >
            Add six demo landscapes
          </button>
        </div>
        <p role="status" className="break-words text-sm text-tertiary">
          {message}
        </p>
      </section>
      <div className="space-y-3 rounded-xl bg-surface-container p-6 text-sm text-slate-300">
        <p>
          Originals are copied into encrypted storage. Thumbnails stay
          unencrypted. Your source files stay in place. Imports skip Windows
          application data, recognized library storage and links.
        </p>
        <p>
          View imports in the{" "}
          <Link className="text-primary" to="/gallery">
            Gallery
          </Link>
          . Approve still images in the{" "}
          <Link className="text-primary" to="/queue">
            Inbox
          </Link>{" "}
          before using them on your desktop.
        </p>
        <p className="break-words text-slate-400">{model}</p>
      </div>
    </main>
  );
}
