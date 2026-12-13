import { Icon } from "@/components/ui/Icon";
import { useDashboardState } from "@/hooks/useDashboardState";

export function GhostModeOverlay() {
  const { exitGhostMode } = useDashboardState();

  return (
    <div
      className="fixed inset-0 z-[1000] flex flex-col items-center justify-center"
      style={{ backgroundColor: "#020617" }}
      role="dialog"
      aria-modal="true"
      aria-label="Ghost Mode — running in background"
    >
      {/* Ambient tray hint */}
      <div
        className="pointer-events-none absolute inset-0 opacity-40"
        style={{
          backgroundImage:
            "radial-gradient(ellipse 50% 40% at 50% 40%, rgba(19,91,236,0.18), transparent 70%)",
        }}
      />

      <div className="relative z-10 flex max-w-md flex-col items-center px-6 text-center">
        <div className="mb-5 flex h-16 w-16 items-center justify-center rounded-2xl border border-slate-800 bg-slate-950 shadow-[0_0_40px_rgba(19,91,236,0.2)]">
          <Icon name="visibility_off" className="text-[32px] text-primary" />
        </div>
        <h1 className="text-lg font-bold text-on-surface">Ghost Mode</h1>
        <p className="mt-2 text-sm text-slate-500">
          Your library is hidden. Close this window to keep the app in the
          system tray.
        </p>
        <button
          type="button"
          onClick={exitGhostMode}
          className="mt-8 inline-flex items-center gap-2 rounded-lg bg-primary-container px-5 py-2.5 text-xs font-bold uppercase tracking-widest text-white shadow-[0_0_16px_rgba(19,91,236,0.35)] transition-all hover:brightness-110"
        >
          <Icon name="visibility" className="text-[16px]" />
          Restore Window
        </button>
      </div>
    </div>
  );
}
