import { isVideoMedia } from "@/lib/mediaKind";
/**
 * Custom desktop-style context menu for wallpapers.
 * Positioned at cursor; actions mutate index / queue via hooks.
 */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { SetActiveDisplayMenu } from "@/components/ui/SetActiveDisplayMenu";
import { useContextMenu } from "@/hooks/useContextMenu";
import { useDashboardState } from "@/hooks/useDashboardState";
import { useWallpaperIndex } from "@/hooks/useWallpaperIndex";

export function WallpaperContextMenu() {
  const { menu, closeContextMenu } = useContextMenu();
  const { pushLog } = useDashboardState();
  const { setDatabaseState, getWallpaper } = useWallpaperIndex();
  const [rateOpen, setRateOpen] = useState(false);
  const [displayOpen, setDisplayOpen] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ x: 0, y: 0 });

  useEffect(() => {
    setRateOpen(false);
    setDisplayOpen(false);
  }, [menu?.wallpaper.id, menu?.x, menu?.y]);

  useLayoutEffect(() => {
    if (!menu) return;
    const pad = 8;
    const w = panelRef.current?.offsetWidth ?? 220;
    const h = panelRef.current?.offsetHeight ?? 200;
    const x = Math.min(menu.x, window.innerWidth - w - pad);
    const y = Math.min(menu.y, window.innerHeight - h - pad);
    setPos({ x: Math.max(pad, x), y: Math.max(pad, y) });
  }, [menu, rateOpen, displayOpen]);

  const visible = menu && getWallpaper(menu.wallpaper.id);
  if (!menu || !visible) return null;
  const wallpaper = visible;

  function copyId() {
    void navigator.clipboard?.writeText(wallpaper.id).catch(() => {
      /* clipboard may be denied in some embeds */
    });
    pushLog("SYS", `Copied internal ID: ${wallpaper.id}`);
    closeContextMenu();
  }

  async function flagForTriage() {
    try {
      await setDatabaseState(
        (prev) => ({
          ...prev,
          wallpapers: prev.wallpapers.map((w) =>
            w.id === wallpaper.id ? { ...w, needsReview: true } : w,
          ),
        }),
        { silent: true },
      );
    } catch {
      return;
    }
    pushLog("SYNC", `Flagged "${wallpaper.title}" for Triage / review.`);
    closeContextMenu();
  }

  async function setRating(n: number) {
    try {
      await setDatabaseState(
        (prev) => ({
          ...prev,
          wallpapers: prev.wallpapers.map((w) =>
            w.id === wallpaper.id ? { ...w, rating: n } : w,
          ),
        }),
        { silent: true },
      );
    } catch {
      return;
    }
    pushLog("SYNC", `Quick-rated "${wallpaper.title}" → ★${n}`);
    closeContextMenu();
  }

  const items: {
    id: string;
    label: string;
    icon: string;
    onClick?: () => void;
    danger?: boolean;
    submenu?: boolean;
  }[] = [
    {
      id: "rate",
      label: "Quick Rate",
      icon: "star",
      submenu: true,
    },
    {
      id: "copy",
      label: "Copy Internal ID",
      icon: "content_copy",
      onClick: copyId,
    },
    {
      id: "triage",
      label: "Move to Triage / Flag for Review",
      icon: "flag",
      onClick: flagForTriage,
      danger: true,
    },
  ];

  return (
    <div
      data-context-menu
      ref={panelRef}
      className="fixed z-[70] min-w-[220px] overflow-hidden rounded-lg border border-slate-700 bg-slate-950 py-1 shadow-2xl"
      style={{ left: pos.x, top: pos.y }}
      role="menu"
    >
      <div className="border-b border-slate-800 px-3 py-2">
        <p className="truncate text-[11px] font-semibold text-on-surface">
          {wallpaper.title}
        </p>
        <p className="truncate font-mono text-[9px] text-slate-600">
          {wallpaper.resolution}
        </p>
      </div>

      {!wallpaper.needsReview && !isVideoMedia(wallpaper.mainImageUrl) && (
        <SetActiveDisplayMenu
          key={wallpaper.id}
          variant="context"
          wallpaperId={wallpaper.id}
          wallpaperTitle={wallpaper.title}
          onApplied={(label) => {
            pushLog("SYS", `${label} → "${wallpaper.title}".`);
          }}
          onError={(message) => {
            pushLog("WARN", `Failed to set wallpaper: ${message}`);
          }}
          onCloseParent={closeContextMenu}
          onOpenChange={setDisplayOpen}
        />
      )}

      {items.map((item) =>
        item.submenu ? (
          <div key={item.id} className="relative">
            <button
              type="button"
              role="menuitem"
              onClick={() => setRateOpen((v) => !v)}
              className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-[12px] text-slate-300 hover:bg-slate-900 hover:text-white"
            >
              <Icon name={item.icon} className="text-[16px] text-amber-400" />
              <span className="flex-1">{item.label}</span>
              <Icon
                name={rateOpen ? "expand_less" : "chevron_right"}
                className="text-[16px] text-slate-600"
              />
            </button>
            {rateOpen && (
              <div className="flex items-center gap-1 border-t border-slate-800/80 bg-slate-900/50 px-3 py-2">
                {[1, 2, 3, 4, 5].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setRating(n)}
                    className={`flex h-7 w-7 items-center justify-center rounded border text-[11px] font-bold transition-colors ${
                      wallpaper.rating === n
                        ? "border-amber-500/50 bg-amber-500/15 text-amber-300"
                        : "border-slate-700 text-slate-400 hover:border-amber-500/40 hover:text-amber-300"
                    }`}
                    aria-label={`Rate ${n} stars`}
                  >
                    {n}
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : (
          <button
            key={item.id}
            type="button"
            role="menuitem"
            onClick={item.onClick}
            className={`flex w-full items-center gap-2.5 px-3 py-2 text-left text-[12px] transition-colors hover:bg-slate-900 ${
              item.danger
                ? "text-amber-400/90 hover:text-amber-300"
                : "text-slate-300 hover:text-white"
            }`}
          >
            <Icon
              name={item.icon}
              className={`text-[16px] ${
                item.danger ? "text-amber-500" : "text-slate-500"
              }`}
            />
            {item.label}
          </button>
        ),
      )}
    </div>
  );
}
