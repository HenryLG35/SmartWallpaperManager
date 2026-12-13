import { useEffect, useState } from "react";
import { getSystemStats } from "@/lib/tauri/stats";
import { Icon } from "@/components/ui/Icon";
import type { SystemStats } from "@/types";
import { useDashboardState } from "@/hooks/useDashboardState";
import { useWallpaperIndex } from "@/hooks/useWallpaperIndex";

function fmtStorage(gb: number): string {
  if (gb >= 1000) return `${(gb / 1024).toFixed(1)} TB`;
  return `${gb.toFixed(1)} GB`;
}

function LiveBar({ pct, danger = 85 }: { pct: number; danger?: number }) {
  const clamped = Math.min(Math.max(pct, 0), 100);
  const hot = clamped >= danger;
  return (
    <div className="relative mt-3 h-1 w-full overflow-hidden rounded-full bg-slate-900">
      <div
        className={`h-full rounded-full transition-all duration-1000 ${
          hot ? "bg-amber-500" : "bg-primary-container"
        }`}
        style={{ width: `${clamped.toFixed(1)}%` }}
      />
    </div>
  );
}

function SkeletonCard({ label }: { label: string }) {
  return (
    <div className="rounded border border-slate-800 bg-surface-container-lowest p-5">
      <p className="mb-1 text-[10px] font-bold uppercase tracking-widest text-slate-500">
        {label}
      </p>
      <div className="h-8 w-24 animate-pulse rounded bg-slate-800" />
      <div className="mt-3 h-1 w-full animate-pulse rounded-full bg-slate-800" />
    </div>
  );
}

export function StatsWidgets() {
  const { enginePaused } = useDashboardState();
  const { databaseState } = useWallpaperIndex();
  const [stats, setStats] = useState<SystemStats | null>(null);
  const [error, setError] = useState(false);

  const wallpaperCount = databaseState.wallpapers.length;
  const taggedCount = databaseState.wallpapers.filter(
    (w) => w.tags.length > 0,
  ).length;
  const taggedPct =
    wallpaperCount === 0
      ? 0
      : Math.round((taggedCount / wallpaperCount) * 1000) / 10;

  useEffect(() => {
    let cancelled = false;

    async function fetchStats() {
      try {
        const data = await getSystemStats();
        if (!cancelled) {
          setStats(data);
          setError(false);
        }
      } catch {
        if (!cancelled) setError(true);
      }
    }

    fetchStats();
    const refresh = () => {
      if (!document.hidden) void fetchStats();
    };
    document.addEventListener("visibilitychange", refresh);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);

  // Keep the last reading on refresh errors. Only show a skeleton on initial load.
  const diskUsed = stats ? fmtStorage(stats.usedDiskGb) : error ? "—" : null;
  const diskTotal = stats ? fmtStorage(stats.totalDiskGb) : null;
  const diskPct = stats?.diskUsagePercent ?? 0;

  const ramUsed = stats
    ? `${stats.usedRamGb.toFixed(1)} GB`
    : error
      ? "—"
      : null;
  const ramTotal = stats ? `${stats.totalRamGb.toFixed(1)} GB` : null;
  const ramPct = stats?.ramUsagePercent ?? 0;

  return (
    <div className="mb-8 grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-4">
      <div className="rounded border border-slate-800 bg-surface-container-lowest p-5">
        <p className="mb-1 text-[10px] font-bold uppercase tracking-widest text-slate-500">
          Visible items
        </p>
        <div className="flex items-baseline gap-2">
          <span className="text-2xl font-bold text-white">
            {wallpaperCount.toLocaleString()}
          </span>
          <span className="text-[10px] font-mono font-bold text-slate-500">
            in library
          </span>
        </div>
      </div>

      {diskUsed === null ? (
        <SkeletonCard label="Disk Usage" />
      ) : (
        <div className="rounded border border-slate-800 bg-surface-container-lowest p-5">
          <p className="mb-1 text-[10px] font-bold uppercase tracking-widest text-slate-500">
            Disk Usage
          </p>
          <div className="flex items-baseline gap-2">
            <span className="text-2xl font-bold text-white">{diskUsed}</span>
            {diskTotal && (
              <span className="font-mono text-[10px] text-slate-500">
                / {diskTotal}
              </span>
            )}
          </div>
          <LiveBar pct={diskPct} />
          <p className="mt-1.5 text-right font-mono text-[9px] text-slate-600">
            {stats ? `${diskPct.toFixed(1)}%` : "—"}
          </p>
        </div>
      )}

      {ramUsed === null ? (
        <SkeletonCard label="RAM Usage" />
      ) : (
        <div className="rounded border border-slate-800 bg-surface-container-lowest p-5">
          <p className="mb-1 text-[10px] font-bold uppercase tracking-widest text-slate-500">
            RAM Usage
          </p>
          <div className="flex items-baseline gap-2">
            <span className="text-2xl font-bold text-white">{ramUsed}</span>
            {ramTotal && (
              <span className="font-mono text-[10px] text-slate-500">
                / {ramTotal}
              </span>
            )}
          </div>
          <LiveBar pct={ramPct} />
          <p className="mt-1.5 text-right font-mono text-[9px] text-slate-600">
            {stats ? `${ramPct.toFixed(1)}%` : "—"}
          </p>
        </div>
      )}

      <div className="rounded border border-slate-800 bg-surface-container-lowest p-5">
        <p className="mb-1 text-[10px] font-bold uppercase tracking-widest text-slate-500">
          Tagged Data
        </p>
        <div className="flex items-baseline gap-2">
          <span className="text-2xl font-bold text-white">{taggedPct}%</span>
          <span className="font-mono text-[10px] text-slate-500">
            {taggedCount}/{wallpaperCount}
          </span>
        </div>
      </div>

      <div
        className={`group relative overflow-hidden rounded border p-5 ${
          enginePaused
            ? "border-amber-700/50 bg-amber-950/40"
            : "border-primary-container bg-primary-container"
        }`}
      >
        <div className="pointer-events-none absolute -right-4 -top-4 opacity-10 transition-transform duration-700 group-hover:rotate-12">
          <Icon name="settings_suggest" className="text-[96px]" />
        </div>
        <p
          className={`mb-1 text-[10px] font-bold uppercase tracking-widest ${
            enginePaused ? "text-amber-200/70" : "text-white/70"
          }`}
        >
          Engine Status
        </p>
        <div className="flex items-center gap-2">
          <div
            className={`h-2.5 w-2.5 rounded-full ${
              enginePaused
                ? "bg-amber-400"
                : "animate-pulse bg-white shadow-[0_0_8px_rgba(255,255,255,0.8)]"
            }`}
          />
          <span className="text-2xl font-bold uppercase text-white">
            {enginePaused ? "Paused" : "Ready"}
          </span>
        </div>
        <p
          className={`mt-1 font-mono text-[10px] ${
            enginePaused ? "text-amber-200/80" : "text-white/80"
          }`}
        >
          {enginePaused ? "Rotation held" : "Checks every minute"}
        </p>
      </div>
    </div>
  );
}
