/**
 * Live `IDesktopWallpaper` monitor list for the picker UI.
 */
import { useEffect, useState } from "react";
import { getDesktopMonitors, type DesktopMonitor } from "@/lib/tauri/desktop";

export type { DesktopMonitor };

export function monitorDisplayNumber(
  monitor: DesktopMonitor,
  index: number,
): number {
  return monitor.index + 1 || index + 1;
}

export function monitorOrientationLabel(
  monitor: DesktopMonitor,
): "Portrait" | "Landscape" {
  return monitor.isPortrait ? "Portrait" : "Landscape";
}

/** e.g. "Set for Monitor 1 (Landscape)" */
export function setForMonitorLabel(
  monitor: DesktopMonitor,
  index: number,
): string {
  return `Set for Monitor ${monitorDisplayNumber(monitor, index)} (${monitorOrientationLabel(monitor)})`;
}

export function useMonitors() {
  const [monitors, setMonitors] = useState<DesktopMonitor[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    void getDesktopMonitors()
      .then((list) => {
        if (cancelled) return;
        setMonitors(list);
        setError(null);
      })
      .catch((err) => {
        if (cancelled) return;
        setMonitors([]);
        setError(String(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return { monitors, loading, error };
}
