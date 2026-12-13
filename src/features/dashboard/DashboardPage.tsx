import { Link } from "react-router-dom";
import { useDashboardState } from "@/hooks/useDashboardState";
import { useMonitors } from "@/hooks/useMonitors";
import { useWallpaperIndex } from "@/hooks/useWallpaperIndex";
import { RecentlyVaulted } from "./components/RecentlyVaulted";
import { StatsWidgets } from "./components/StatsWidgets";
import { SystemConsole } from "./components/SystemConsole";

export function DashboardPage() {
  const { enginePaused, logs, toggleEngine } = useDashboardState();
  const { monitors, loading, error } = useMonitors();
  const { databaseState } = useWallpaperIndex();
  return (
    <>
      <StatsWidgets />
      <section className="mb-8 rounded-xl border border-slate-800 bg-surface-container-low p-6">
        <header className="flex flex-wrap items-center gap-4">
          <h1 className="mr-auto text-xl font-bold">Desktop displays</h1>
          <Link className="text-sm text-primary" to="/automations">
            Rotation rules
          </Link>
          <button
            className="rounded border border-slate-700 px-4 py-2 text-sm"
            onClick={toggleEngine}
          >
            {enginePaused ? "Resume" : "Pause"} rotation
          </button>
        </header>
        <div className="my-5 flex flex-wrap gap-4">
          {loading ? (
            "Detecting displays…"
          ) : error ? (
            <p role="alert">{error}</p>
          ) : monitors.length === 0 ? (
            "Windows returned no individual wallpaper targets."
          ) : (
            monitors.map((m) => (
              <div
                key={m.index}
                className="rounded-lg border border-slate-700 bg-surface-container px-6 py-4"
              >
                <strong>Display {m.index + 1}</strong>
                {!m.id && (
                  <p className="text-xs text-tertiary">
                    Individual assignment unavailable
                  </p>
                )}
                <p className="mt-2 text-sm text-slate-400">
                  {m.width && m.height
                    ? m.width + " × " + m.height
                    : "Size unavailable"}
                </p>
              </div>
            ))
          )}
        </div>
        <p className="text-sm text-slate-400">
          Approve images in the{" "}
          <Link className="text-primary" to="/queue">
            Inbox
          </Link>
          , then choose a display from the{" "}
          <Link className="text-primary" to="/gallery">
            Gallery
          </Link>
          .
        </p>
        {!databaseState.wallpapers.length && (
          <Link
            className="mt-4 inline-block rounded bg-primary-container px-4 py-2 text-sm text-white"
            to="/upload"
          >
            Import files or try the demo gallery
          </Link>
        )}
      </section>
      <div className="mb-8 grid grid-cols-1 gap-8 lg:grid-cols-12">
        <SystemConsole logs={logs} />
        <RecentlyVaulted />
      </div>
    </>
  );
}
