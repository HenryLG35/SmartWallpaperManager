import { Link } from "react-router-dom";
import { useLocation } from "react-router-dom";
import { Icon } from "@/components/ui/Icon";
import { useDashboardState } from "@/hooks/useDashboardState";

const breadcrumbs: Record<string, string> = {
  "/": "System / Dashboard",
  "/gallery": "System / Gallery",
  "/tags": "System / Tags",
  "/upload": "Library / Import",
  "/automations": "System / Automations",
  "/queue": "System / Triage Inbox",
  "/inbox": "System / Triage Inbox",
  "/settings": "System / Settings",
};

export function Header() {
  const { pathname } = useLocation();
  const crumb = breadcrumbs[pathname] ?? "System";
  const { isSafeModeEnabled, safetyPhase, toggleSafeMode, enterGhostMode } =
    useDashboardState();

  const confirmed = safetyPhase === "locked" || safetyPhase === "unlocked";
  return (
    <header
      className="flex h-14 shrink-0 items-center justify-between border-b border-slate-800 px-6"
      style={{
        backgroundColor: "rgba(2,6,23,0.95)",
        backdropFilter: "blur(12px)",
      }}
    >
      <span className="uppercase tracking-[0.2em] text-[10px] font-bold text-slate-400">
        {crumb}
      </span>
      <div className="flex items-center gap-1 text-slate-400">
        <button
          type="button"
          onClick={enterGhostMode}
          title="Minimize to Ghost Mode — run quietly in the background"
          aria-label="Minimize to Ghost Mode"
          className="rounded-md p-2 transition-colors hover:bg-slate-800/80 hover:text-primary"
        >
          <Icon name="visibility_off" className="text-[18px]" />
        </button>
        <button
          type="button"
          onClick={toggleSafeMode}
          title={
            !confirmed
              ? "Safe Mode unconfirmed — request lock"
              : isSafeModeEnabled
                ? "Safe Mode on — unlock via Settings → Security & Privacy"
                : "Safe Mode off — click to lock"
          }
          aria-pressed={confirmed ? isSafeModeEnabled : undefined}
          aria-label={
            !confirmed
              ? "Request Safe Mode lock"
              : isSafeModeEnabled
                ? "Safe Mode is on; unlock from Settings"
                : "Enable Safe Mode"
          }
          className={`rounded-md p-2 transition-colors ${
            isSafeModeEnabled
              ? "text-amber-400 hover:bg-amber-950/40"
              : "text-slate-500 hover:bg-slate-800/80 hover:text-slate-300"
          }`}
        >
          <Icon
            name={
              !confirmed ? "sync" : isSafeModeEnabled ? "lock" : "lock_open"
            }
            fill={confirmed && isSafeModeEnabled}
            className="text-[18px]"
          />
        </button>
        <Link
          to="/settings"
          className="rounded-md p-2 transition-colors hover:bg-slate-800/80 hover:text-primary"
          aria-label="Settings"
        >
          <Icon name="settings" className="text-[18px]" />
        </Link>
      </div>
    </header>
  );
}
