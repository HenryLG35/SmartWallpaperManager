/**
 * Dropdown / submenu: apply a wallpaper to every display or one monitor.
 */
import { useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { setActiveWallpaper } from "@/lib/tauri/desktop";
import {
  setForMonitorLabel,
  useMonitors,
  type DesktopMonitor,
} from "@/hooks/useMonitors";

interface SetActiveDisplayMenuProps {
  wallpaperId: string;
  wallpaperTitle: string;
  variant: "context" | "detail";
  disabled?: boolean;
  isActive?: boolean;
  onApplied?: (label: string) => void;
  onError?: (message: string) => void;
  onCloseParent?: () => void;
  onOpenChange?: (open: boolean) => void;
}

export function SetActiveDisplayMenu({
  wallpaperId,
  wallpaperTitle,
  variant,
  disabled = false,
  isActive = false,
  onApplied,
  onError,
  onCloseParent,
  onOpenChange,
}: SetActiveDisplayMenuProps) {
  const { monitors, loading } = useMonitors();
  const [open, setOpen] = useState(false);
  const [failure, setFailure] = useState("");
  const [busy, setBusy] = useState(false);

  async function apply(monitor: DesktopMonitor | null) {
    if (busy || disabled) return;
    setFailure("");
    setBusy(true);
    const label = monitor
      ? setForMonitorLabel(monitor, monitors.indexOf(monitor))
      : "Set for All Monitors";
    try {
      await setActiveWallpaper(wallpaperId, monitor?.id ?? null);
      setOpen(false);
      onApplied?.(label);
      onCloseParent?.();
    } catch (err) {
      setFailure(String(err));
      onError?.(String(err));
    } finally {
      setBusy(false);
    }
  }

  const options = (
    <div
      className={
        variant === "context"
          ? "border-t border-slate-800/80 bg-slate-900/50 py-1"
          : "mt-1 overflow-hidden rounded-lg border border-slate-700 bg-slate-950 py-1 shadow-xl"
      }
      role="menu"
    >
      <MonitorOption
        label="Set for All Monitors"
        icon="select_all"
        busy={busy}
        onClick={() => void apply(null)}
      />
      {failure && (
        <p role="alert" className="p-2 text-xs text-red-300">
          {failure}
        </p>
      )}
      {loading && (
        <p className="px-3 py-1.5 font-mono text-[10px] text-slate-600">
          Detecting displays…
        </p>
      )}
      {!loading &&
        monitors
          .filter((m) => m.id)
          .map((m, i) => (
            <MonitorOption
              key={m.id}
              label={setForMonitorLabel(m, i)}
              icon={
                m.isPortrait
                  ? "stay_current_portrait"
                  : "stay_current_landscape"
              }
              hint={
                m.width > 0 && m.height > 0
                  ? `${m.width}×${m.height}`
                  : undefined
              }
              busy={busy}
              onClick={() => void apply(m)}
            />
          ))}
    </div>
  );

  if (variant === "context") {
    return (
      <div className="relative">
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            setOpen((v) => {
              const next = !v;
              onOpenChange?.(next);
              return next;
            });
          }}
          className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-[12px] text-slate-300 hover:bg-slate-900 hover:text-white"
        >
          <Icon name="display_settings" className="text-[16px] text-primary" />
          <span className="flex-1">Set wallpaper</span>
          <Icon
            name={open ? "expand_less" : "chevron_right"}
            className="text-[16px] text-slate-600"
          />
        </button>
        {open && options}
      </div>
    );
  }

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        disabled={disabled || busy}
        aria-expanded={open}
        aria-haspopup="menu"
        className={`flex w-full items-center justify-center gap-2.5 rounded-lg py-3.5 text-xs font-bold uppercase tracking-widest text-white transition-all disabled:cursor-not-allowed ${
          isActive
            ? "bg-primary-container shadow-[0_0_24px_rgba(19,91,236,0.5)] brightness-110"
            : busy
              ? "bg-primary-container/60 shadow-none"
              : "bg-primary-container/80 shadow-[0_0_16px_rgba(19,91,236,0.25)] hover:bg-primary-container hover:shadow-[0_0_24px_rgba(19,91,236,0.4)]"
        }`}
      >
        {busy ? (
          <>
            <span
              className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white"
              aria-hidden
            />
            Setting…
          </>
        ) : isActive ? (
          <>
            <Icon name="check_circle" fill className="text-[20px]" />
            Applied
            <Icon name="expand_more" className="text-[18px] opacity-80" />
          </>
        ) : (
          <>
            <Icon name="display_settings" className="text-[20px]" />
            Set wallpaper
            <Icon name="expand_more" className="text-[18px] opacity-80" />
          </>
        )}
      </button>
      {open && options}
      <span className="sr-only">{wallpaperTitle}</span>
    </div>
  );
}

function MonitorOption({
  label,
  icon,
  hint,
  busy,
  onClick,
}: {
  label: string;
  icon: string;
  hint?: string;
  busy: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      disabled={busy}
      onClick={onClick}
      className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-[12px] text-slate-300 transition-colors hover:bg-slate-900 hover:text-white disabled:opacity-50"
    >
      <Icon name={icon} className="text-[16px] text-slate-500" />
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {hint && (
        <span className="shrink-0 font-mono text-[9px] text-slate-600">
          {hint}
        </span>
      )}
    </button>
  );
}
