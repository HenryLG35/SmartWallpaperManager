/**
 * Open the command palette with Cmd/Ctrl+K.
 * Searches tags, wallpapers, pages, and quick actions.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Icon } from "@/components/ui/Icon";
import { useDashboardState } from "@/hooks/useDashboardState";
import { useWallpaperIndex } from "@/hooks/useWallpaperIndex";

type ResultKind = "page" | "tag" | "wallpaper" | "action";

interface PaletteResult {
  id: string;
  kind: ResultKind;
  label: string;
  sub?: string;
  icon: string;
  run: () => void;
}

const PAGES: { path: string; label: string; icon: string; keywords: string }[] =
  [
    {
      path: "/gallery",
      label: "Gallery",
      icon: "grid_view",
      keywords: "gallery media library",
    },
    {
      path: "/queue",
      label: "Triage Inbox",
      icon: "inbox",
      keywords: "triage inbox queue review",
    },
    {
      path: "/automations",
      label: "Automations",
      icon: "bolt",
      keywords: "automations rules engine",
    },
    {
      path: "/settings",
      label: "Settings",
      icon: "settings",
      keywords: "settings preferences",
    },
    {
      path: "/",
      label: "Dashboard",
      icon: "dashboard",
      keywords: "dashboard home monitor",
    },
    { path: "/tags", label: "Tags", icon: "sell", keywords: "tags taxonomy" },
    {
      path: "/upload",
      label: "Import",
      icon: "upload",
      keywords: "upload import vault",
    },
  ];

function matchesQuery(haystack: string, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return haystack.toLowerCase().includes(q);
}

export function CommandPalette() {
  const navigate = useNavigate();
  const { databaseState } = useWallpaperIndex();
  const { toggleSafeMode, toggleEngine, enginePaused, safetyPhase, pushLog } =
    useDashboardState();

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const close = useCallback(() => {
    setOpen(false);
    setQuery("");
    setActiveIndex(0);
  }, []);

  /* Global hotkey */
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((prev) => {
          if (prev) {
            setQuery("");
            setActiveIndex(0);
            return false;
          }
          setQuery("");
          setActiveIndex(0);
          return true;
        });
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (!open) return;
    const t = window.setTimeout(() => inputRef.current?.focus(), 10);
    return () => window.clearTimeout(t);
  }, [open]);

  const results = useMemo((): PaletteResult[] => {
    const q = query.trim().toLowerCase();
    const out: PaletteResult[] = [];
    const searching = q.length > 0;

    for (const page of PAGES) {
      if (
        !searching ||
        matchesQuery(page.label, q) ||
        matchesQuery(page.keywords, q) ||
        matchesQuery(page.path, q)
      ) {
        out.push({
          id: `page:${page.path}`,
          kind: "page",
          label: page.label,
          sub: page.path,
          icon: page.icon,
          run: () => {
            navigate(page.path);
            close();
          },
        });
      }
    }

    if (searching) {
      for (const tag of databaseState.tags) {
        if (!matchesQuery(`${tag.name} ${tag.id}`, q)) continue;
        out.push({
          id: `tag:${tag.id}`,
          kind: "tag",
          label: tag.name,
          sub: `Tag · ${tag.category.type}`,
          icon: "sell",
          run: () => {
            navigate(`/tags/${tag.id}`);
            close();
          },
        });
      }

      for (const w of databaseState.wallpapers) {
        if (!matchesQuery(`${w.title} ${w.id}`, q)) continue;
        out.push({
          id: `wp:${w.id}`,
          kind: "wallpaper",
          label: w.title,
          sub: `Wallpaper · ${w.id}`,
          icon: "image",
          run: () => {
            navigate(`/gallery/${w.id}`);
            close();
          },
        });
      }
    }

    const actions: PaletteResult[] = [
      {
        id: "action:safe",
        kind: "action",
        /* Disabling is password-gated and lives in Settings, so this entry only
           advertises what it can actually do from here. */
        label:
          safetyPhase === "locked"
            ? "Safe Mode — how to unlock"
            : "Enable Safe Mode",
        sub:
          safetyPhase === "locked"
            ? "Requires master password in Settings"
            : "Hide sensitive media from all views",
        icon: "lock",
        run: () => {
          toggleSafeMode();
          close();
        },
      },
      {
        id: "action:pause",
        kind: "action",
        label: enginePaused ? "Resume Engine" : "Pause Engine",
        sub: "Rotation engine",
        icon: enginePaused ? "play_arrow" : "pause",
        run: () => {
          toggleEngine();
          close();
        },
      },
    ];

    for (const a of actions) {
      if (
        !searching ||
        matchesQuery(a.label, q) ||
        matchesQuery(a.sub ?? "", q) ||
        matchesQuery("toggle safe mode pause engine", q)
      ) {
        out.push(a);
      }
    }

    return out.slice(0, 40);
  }, [
    query,
    databaseState.tags,
    databaseState.wallpapers,
    navigate,
    close,
    safetyPhase,
    toggleSafeMode,
    enginePaused,
    toggleEngine,
  ]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>(
      `[data-palette-index="${activeIndex}"]`,
    );
    el?.scrollIntoView({ block: "nearest" });
  }, [activeIndex]);

  const runActive = useCallback(() => {
    const item = results[activeIndex];
    if (!item) return;
    pushLog("SYS", `[Cmd+K]: ${item.label}`);
    item.run();
  }, [results, activeIndex, pushLog]);

  if (!open) return null;

  const kindLabel: Record<ResultKind, string> = {
    page: "Page",
    tag: "Tag",
    wallpaper: "Wallpaper",
    action: "Action",
  };

  return (
    <div className="fixed inset-0 z-[90] flex items-start justify-center px-4 pt-[12vh]">
      <button
        type="button"
        className="absolute inset-0 bg-black/70 backdrop-blur-sm"
        aria-label="Close command palette"
        onClick={close}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        className="relative z-10 flex w-full max-w-xl flex-col overflow-hidden rounded-xl border border-slate-700 bg-slate-950 shadow-2xl"
      >
        <div className="flex items-center gap-3 border-b border-slate-800 px-4 py-3">
          <Icon name="search" className="text-[20px] text-slate-500" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setActiveIndex((i) =>
                  results.length ? Math.min(i + 1, results.length - 1) : 0,
                );
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setActiveIndex((i) => Math.max(i - 1, 0));
              } else if (e.key === "Enter") {
                e.preventDefault();
                runActive();
              } else if (e.key === "Escape") {
                e.preventDefault();
                close();
              }
            }}
            placeholder="Search tags, wallpapers, pages, actions…"
            className="flex-1 bg-transparent text-sm text-on-surface placeholder:text-slate-600 focus:outline-none"
          />
          <kbd className="rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] text-slate-500">
            ESC
          </kbd>
        </div>

        <div
          ref={listRef}
          className="max-h-[min(420px,50vh)] overflow-y-auto py-2 scrollbar-thin scrollbar-thumb-surface-container-highest/50 scrollbar-track-transparent"
        >
          {results.length === 0 ? (
            <p className="px-4 py-8 text-center text-xs text-slate-600">
              No matches for “{query}”
            </p>
          ) : (
            results.map((item, i) => (
              <button
                key={item.id}
                type="button"
                data-palette-index={i}
                onMouseEnter={() => setActiveIndex(i)}
                onClick={() => {
                  pushLog("SYS", `[Cmd+K]: ${item.label}`);
                  item.run();
                }}
                className={`flex w-full items-center gap-3 px-4 py-2.5 text-left transition-colors ${
                  i === activeIndex
                    ? "bg-primary-container/20 text-white"
                    : "text-slate-300 hover:bg-slate-900/80"
                }`}
              >
                <Icon
                  name={item.icon}
                  className={`text-[18px] ${
                    i === activeIndex ? "text-primary" : "text-slate-500"
                  }`}
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{item.label}</p>
                  {item.sub && (
                    <p className="truncate font-mono text-[10px] text-slate-500">
                      {item.sub}
                    </p>
                  )}
                </div>
                <span className="shrink-0 rounded border border-slate-800 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-widest text-slate-600">
                  {kindLabel[item.kind]}
                </span>
              </button>
            ))
          )}
        </div>

        <div className="flex items-center gap-3 border-t border-slate-800 px-4 py-2 font-mono text-[10px] text-slate-600">
          <span>↑↓ Navigate</span>
          <span>↵ Select</span>
          <span className="ml-auto">⌘K / Ctrl+K</span>
        </div>
      </div>
    </div>
  );
}
