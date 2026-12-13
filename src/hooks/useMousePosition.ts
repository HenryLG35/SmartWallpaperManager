/**
 * Track pointer position relative to a container (or the viewport).
 * Returns normalized coords in [-1, 1] relative to the element center,
 * plus raw clientX/clientY.
 */
import { useCallback, useEffect, useState, type RefObject } from "react";

export interface MousePosition {
  /** Normalized X from center (-1 left to +1 right). */
  x: number;
  /** Normalized Y from center (-1 top to +1 bottom). */
  y: number;
  clientX: number;
  clientY: number;
}

const IDLE: MousePosition = { x: 0, y: 0, clientX: 0, clientY: 0 };

export function useMousePosition(
  containerRef: RefObject<HTMLElement | null>,
  enabled = true,
): MousePosition {
  const [pos, setPos] = useState<MousePosition>(IDLE);

  const onMove = useCallback(
    (e: PointerEvent) => {
      const el = containerRef.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      const nx = r.width > 0 ? (e.clientX - cx) / (r.width / 2) : 0;
      const ny = r.height > 0 ? (e.clientY - cy) / (r.height / 2) : 0;
      setPos({
        x: Math.max(-1, Math.min(1, nx)),
        y: Math.max(-1, Math.min(1, ny)),
        clientX: e.clientX,
        clientY: e.clientY,
      });
    },
    [containerRef],
  );

  useEffect(() => {
    if (!enabled) {
      setPos(IDLE);
      return;
    }
    const el = containerRef.current;
    if (!el) return;

    el.addEventListener("pointermove", onMove);
    const onLeave = () => setPos(IDLE);
    el.addEventListener("pointerleave", onLeave);
    return () => {
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerleave", onLeave);
    };
  }, [containerRef, enabled, onMove]);

  return pos;
}
