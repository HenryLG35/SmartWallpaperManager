/**
 * Global right-click context menu state.
 * Tracks cursor coordinates + wallpaper payload; closes on outside click / Escape.
 */
import {
  createContext,
  createElement,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import type { Wallpaper } from "@/types";

export interface ContextMenuData {
  x: number;
  y: number;
  wallpaper: Wallpaper;
}

interface ContextMenuValue {
  menu: ContextMenuData | null;
  openContextMenu: (data: ContextMenuData) => void;
  closeContextMenu: () => void;
}

const ContextMenuContext = createContext<ContextMenuValue | null>(null);

export function ContextMenuProvider({ children }: { children: ReactNode }) {
  const [menu, setMenu] = useState<ContextMenuData | null>(null);

  const openContextMenu = useCallback((data: ContextMenuData) => {
    setMenu(data);
  }, []);

  const closeContextMenu = useCallback(() => {
    setMenu(null);
  }, []);

  useEffect(() => {
    if (!menu) return;

    function onPointerDown(e: MouseEvent) {
      const target = e.target as HTMLElement | null;
      if (target?.closest("[data-context-menu]")) return;
      setMenu(null);
    }

    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setMenu(null);
    }

    function onScroll() {
      setMenu(null);
    }

    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKey);
    window.addEventListener("scroll", onScroll, true);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, [menu]);

  const value = useMemo(
    () => ({ menu, openContextMenu, closeContextMenu }),
    [menu, openContextMenu, closeContextMenu],
  );

  return createElement(ContextMenuContext.Provider, { value }, children);
}

export function useContextMenu(): ContextMenuValue {
  const ctx = useContext(ContextMenuContext);
  if (!ctx) {
    throw new Error("useContextMenu must be used within <ContextMenuProvider>");
  }
  return ctx;
}
