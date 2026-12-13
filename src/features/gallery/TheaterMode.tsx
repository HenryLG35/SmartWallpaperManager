import { useCallback, useEffect, useMemo, useRef } from "react";
import { Icon } from "@/components/ui/Icon";
import { toDisplaySrc } from "@/lib/displaySrc";
import { isVideoMedia } from "@/lib/mediaKind";
import { wallpaperHasSensitiveContent } from "@/lib/contentSafety";
import {
  useDashboardState,
  type TheaterOverlayFilter,
} from "@/hooks/useDashboardState";
import { useMousePosition } from "@/hooks/useMousePosition";
import { useWallpaperIndex } from "@/hooks/useWallpaperIndex";

/** Pass the raw path or URL. Theater Mode resolves it with toDisplaySrc. */
export interface TheaterModeItem {
  id: string;
  src: string;
  label?: string;
  wallpaperId: string;
}

interface TheaterModeProps {
  /** Variants or filtered gallery items in navigation order. */
  items: TheaterModeItem[];
  index: number;
  /** Optional label for the sequence (e.g. "Filtered Set") shown in the page pill. */
  contextLabel?: string;
  onClose: () => void;
  /** Fired whenever the viewer navigates to a different item (arrow keys or click zones). */
  onIndexChange: (index: number, item: TheaterModeItem) => void;
}

function TheaterShaderOverlay({ filter }: { filter: TheaterOverlayFilter }) {
  if (filter === "none") return null;

  if (filter === "crt") {
    return (
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 z-[5] mix-blend-overlay"
        style={{
          backgroundImage:
            "repeating-linear-gradient(0deg, rgba(0,0,0,0.22) 0px, rgba(0,0,0,0.22) 1px, transparent 1px, transparent 3px)",
          opacity: 0.55,
        }}
      />
    );
  }

  if (filter === "vhs") {
    return (
      <>
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 z-[5] mix-blend-screen"
          style={{
            background:
              "linear-gradient(90deg, rgba(255,0,80,0.12) 0%, transparent 35%, transparent 65%, rgba(0,220,255,0.12) 100%)",
            opacity: 0.7,
          }}
        />
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 z-[5] mix-blend-soft-light"
          style={{
            backgroundImage:
              "repeating-linear-gradient(0deg, rgba(255,255,255,0.04) 0px, transparent 2px, transparent 4px)",
            opacity: 0.5,
          }}
        />
      </>
    );
  }

  /* vignette */
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute inset-0 z-[5] mix-blend-multiply"
      style={{
        background:
          "radial-gradient(ellipse at center, transparent 42%, rgba(0,0,0,0.55) 78%, rgba(0,0,0,0.92) 100%)",
      }}
    />
  );
}

/** Use the arrow keys or the outer 20% of the screen to change pages. */
export function TheaterMode({
  items,
  index,
  contextLabel,
  onClose,
  onIndexChange,
}: TheaterModeProps) {
  const { isSafeModeEnabled, hwAccelEffectsEnabled, theaterOverlayFilter } =
    useDashboardState();
  const { databaseState } = useWallpaperIndex();
  const stageRef = useRef<HTMLDivElement>(null);
  const mouse = useMousePosition(stageRef, hwAccelEffectsEnabled);

  const goNext = useCallback(() => {
    if (items[index + 1]) onIndexChange(index + 1, items[index + 1]);
  }, [items, index, onIndexChange]);

  const goPrev = useCallback(() => {
    if (items[index - 1]) onIndexChange(index - 1, items[index - 1]);
  }, [items, index, onIndexChange]);

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (
        e.defaultPrevented ||
        (e.target instanceof Element &&
          e.target.closest(
            "input, textarea, select, [aria-labelledby='safe-mode-modal-title']",
          ))
      )
        return;
      if (e.key === "ArrowRight") {
        e.preventDefault();
        goNext();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        goPrev();
      } else if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [goNext, goPrev, onClose]);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, []);

  const current = items[index];
  // Variant ids are local to an image. Resolve their owner in the visible index.
  const owner = databaseState.wallpapers.find(
    (w) => w.id === current?.wallpaperId,
  );
  const authorized =
    owner &&
    (!isSafeModeEnabled || !wallpaperHasSensitiveContent(owner, databaseState));
  useEffect(() => {
    if (!authorized) onClose();
  }, [authorized, onClose]);

  const parallaxStyle = useMemo(() => {
    if (!hwAccelEffectsEnabled) {
      return {
        transform: "translate3d(0,0,0) rotateX(0deg) rotateY(0deg)",
        transition: "transform 400ms ease-out",
        willChange: "transform" as const,
      };
    }
    const tx = mouse.x * 14;
    const ty = mouse.y * 10;
    const ry = mouse.x * -3.5;
    const rx = mouse.y * 3.5;
    return {
      transform: `perspective(1200px) translate3d(${tx}px, ${ty}px, 0) rotateX(${rx}deg) rotateY(${ry}deg) scale(1.02)`,
      transition: "transform 180ms ease-out",
      willChange: "transform" as const,
      transformStyle: "preserve-3d" as const,
    };
  }, [hwAccelEffectsEnabled, mouse.x, mouse.y]);

  if (!current || !authorized) return null;

  const total = items.length;
  const isFirst = index === 0;
  const isLast = index === total - 1;
  const showOverlay = hwAccelEffectsEnabled && theaterOverlayFilter !== "none";

  return (
    <div
      ref={stageRef}
      className="fixed inset-0 z-[999] flex items-center justify-center overflow-hidden"
      style={{ backgroundColor: "#000000", perspective: "1200px" }}
      role="dialog"
      aria-modal="true"
      aria-label="Theater mode viewer"
    >
      <div className="relative z-0 h-full w-full">
        <div
          className="flex h-full w-full items-center justify-center transition-transform duration-200 ease-out will-change-transform"
          style={parallaxStyle}
        >
          {isVideoMedia(current.src) ? (
            <video
              key={current.id}
              src={toDisplaySrc(current.src)}
              autoPlay
              loop
              muted
              playsInline
              className="pointer-events-none h-full w-full select-none object-contain p-4 md:p-10"
              style={{
                backfaceVisibility: "hidden",
              }}
            />
          ) : (
            <img
              key={current.id}
              src={toDisplaySrc(current.src)}
              alt={current.label ?? "Theater mode image"}
              draggable={false}
              className="pointer-events-none h-full w-full select-none object-contain p-4 md:p-10"
              style={{
                backfaceVisibility: "hidden",
              }}
            />
          )}
        </div>
      </div>

      {showOverlay && <TheaterShaderOverlay filter={theaterOverlayFilter} />}

      <button
        type="button"
        onClick={goPrev}
        disabled={isFirst}
        aria-label="Previous image"
        className="absolute inset-y-0 left-0 z-10 flex w-[20%] items-center justify-start pl-3 focus:outline-none disabled:cursor-default"
        style={{ cursor: isFirst ? "default" : "w-resize" }}
      >
        {!isFirst && (
          <span className="flex h-10 w-10 items-center justify-center rounded-full bg-black/0 text-white/0 transition-all duration-200 hover:bg-black/40 hover:text-white/80">
            <Icon name="chevron_left" className="text-[26px]" />
          </span>
        )}
      </button>

      <button
        type="button"
        onClick={goNext}
        disabled={isLast}
        aria-label="Next image"
        className="absolute inset-y-0 right-0 z-10 flex w-[20%] items-center justify-end pr-3 focus:outline-none disabled:cursor-default"
        style={{ cursor: isLast ? "default" : "e-resize" }}
      >
        {!isLast && (
          <span className="flex h-10 w-10 items-center justify-center rounded-full bg-black/0 text-white/0 transition-all duration-200 hover:bg-black/40 hover:text-white/80">
            <Icon name="chevron_right" className="text-[26px]" />
          </span>
        )}
      </button>

      <button
        type="button"
        onClick={onClose}
        aria-label="Close theater mode"
        className="absolute right-5 top-5 z-20 flex items-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-3 py-2 text-white/70 backdrop-blur-sm transition-colors hover:bg-white/10 hover:text-white"
      >
        <Icon name="close" className="text-[18px]" />
        <span className="font-mono text-[10px] uppercase tracking-widest text-white/40">
          Esc
        </span>
      </button>

      {total > 1 && (
        <div className="absolute bottom-6 left-1/2 z-20 -translate-x-1/2 rounded-full border border-white/10 bg-white/5 px-4 py-1.5 backdrop-blur-sm">
          <span className="font-mono text-[11px] font-medium tracking-wide text-white/60">
            {contextLabel
              ? `Image ${index + 1} of ${total}`
              : `Page ${index + 1} / ${total}`}
          </span>
          {contextLabel && (
            <>
              <span className="mx-2 text-white/20">·</span>
              <span className="text-[10px] uppercase tracking-widest text-white/35">
                {contextLabel}
              </span>
            </>
          )}
          {!contextLabel && current.label && (
            <>
              <span className="mx-2 text-white/20">·</span>
              <span className="text-[11px] text-white/40">{current.label}</span>
            </>
          )}
          {contextLabel && current.label && (
            <>
              <span className="mx-2 text-white/20">·</span>
              <span className="text-[11px] text-white/40">{current.label}</span>
            </>
          )}
        </div>
      )}
    </div>
  );
}
