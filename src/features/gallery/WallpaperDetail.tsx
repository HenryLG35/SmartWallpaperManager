import { detailVariants, formatMediaDate } from "@/lib/mediaPresentation";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { Icon } from "@/components/ui/Icon";
import { SetActiveDisplayMenu } from "@/components/ui/SetActiveDisplayMenu";
import {
  toDisplaySrc,
  wallpaperFullSrc,
  wallpaperGridSrc,
} from "@/lib/displaySrc";
import { isVideoMedia } from "@/lib/mediaKind";
import { useDashboardState } from "@/hooks/useDashboardState";
import { useWallpaperIndex } from "@/hooks/useWallpaperIndex";
import {
  buildGalleryTraversal,
  readGalleryTraversal,
  type GalleryTraversalState,
} from "./galleryTraversal";
import { TheaterMode, type TheaterModeItem } from "./TheaterMode";
import { PromptInspector } from "./PromptInspector";
import type { WallpaperVariant } from "@/types";
import { SafeMediaFrame } from "@/components/ui/SafeMediaFrame";
import { wallpaperHasSensitiveContent } from "@/lib/contentSafety";

function SectionHeading({ children }: { children: ReactNode }) {
  return (
    <p className="mb-3 text-[10px] font-bold uppercase tracking-widest text-slate-500">
      {children}
    </p>
  );
}

function SpecCell({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col items-center rounded border border-slate-800 bg-surface-container p-3 text-center">
      <span className="text-[9px] font-bold uppercase tracking-widest text-slate-500">
        {label}
      </span>
      <span className="mt-1.5 font-mono text-[11px] font-bold text-on-surface">
        {value}
      </span>
    </div>
  );
}

function VariantTile({
  variant,
  active,
  onClick,
}: {
  variant: WallpaperVariant;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className={`w-[96px] shrink-0 overflow-hidden rounded-lg border-2 text-left transition-all duration-200 ${
        active
          ? "border-primary-container shadow-[0_0_14px_rgba(19,91,236,0.35)]"
          : "border-slate-800 hover:border-slate-700"
      }`}
    >
      {variant.thumbnailUrl ? (
        <img
          src={toDisplaySrc(variant.thumbnailUrl)}
          alt={variant.label}
          className="aspect-video w-full object-contain"
        />
      ) : (
        <div className="flex aspect-video items-center justify-center bg-surface-container text-slate-500">
          <Icon name="image" className="text-[20px]" />
        </div>
      )}
      <div className="bg-surface-container px-2 py-1.5">
        <p className="truncate text-[10px] font-semibold text-on-surface">
          {variant.label}
        </p>
        <p className="font-mono text-[8px] text-slate-500">
          {variant.resolution}
        </p>
      </div>
    </button>
  );
}

export function WallpaperDetail() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const { pushLog, isSafeModeEnabled } = useDashboardState();
  const { getWallpaper, toggleFavorite, databaseState } = useWallpaperIndex();
  const wallpaper = getWallpaper(id ?? "");
  const obfuscate =
    Boolean(wallpaper) &&
    isSafeModeEnabled &&
    wallpaperHasSensitiveContent(wallpaper!, databaseState);

  const [activeVariantId, setActiveVariantId] = useState<string>("");
  const [isActiveDisplay, setIsActiveDisplay] = useState(false);
  const [isTheaterOpen, setIsTheaterOpen] = useState(false);

  /* Prefer router-carried filtered set; else fall back to full library order. */
  const traversal: GalleryTraversalState = useMemo(() => {
    const fromNav = readGalleryTraversal(location.state);
    if (fromNav && fromNav.ids.length > 0) return fromNav;
    return buildGalleryTraversal(databaseState.wallpapers, "Library");
  }, [location.state, databaseState.wallpapers]);

  const sequenceIds = traversal.ids.filter((seqId) => getWallpaper(seqId));
  const setLabel = traversal.setLabel ?? "Filtered Set";
  const currentIndex = Math.max(
    0,
    sequenceIds.findIndex((seqId) => seqId === (id ?? "")),
  );
  const sequencePosition = sequenceIds.includes(id ?? "")
    ? currentIndex + 1
    : 1;
  const sequenceTotal = Math.max(sequenceIds.length, 1);
  const canTraverse = sequenceIds.length > 1 && sequenceIds.includes(id ?? "");
  const prevId =
    canTraverse && currentIndex > 0 ? sequenceIds[currentIndex - 1] : null;
  const nextId =
    canTraverse && currentIndex < sequenceIds.length - 1
      ? sequenceIds[currentIndex + 1]
      : null;

  const goToWallpaper = useCallback(
    (targetId: string) => {
      navigate(`/gallery/${targetId}`, {
        state: { galleryTraversal: traversal },
        replace: false,
      });
    },
    [navigate, traversal],
  );

  const goPrev = useCallback(() => {
    if (prevId) goToWallpaper(prevId);
  }, [prevId, goToWallpaper]);

  const goNext = useCallback(() => {
    if (nextId) goToWallpaper(nextId);
  }, [nextId, goToWallpaper]);

  /* Reset variant + active-display flag when the wallpaper identity changes. */
  useEffect(() => {
    if (!wallpaper) {
      setIsTheaterOpen(false);
      return;
    }
    setActiveVariantId(detailVariants(wallpaper)[0].id);
    setIsActiveDisplay(false);
  }, [wallpaper?.id]);

  /** First AI assignment that carries generation prompts (fallback: any AI row). */
  const generationAssignment = useMemo(() => {
    if (!wallpaper) return undefined;
    const asgs = databaseState.tagAssignments.filter(
      (a) => a.wallpaperId === wallpaper.id && a.isAiGenerated,
    );
    return asgs.find((a) => a.generationMetadata != null) ?? asgs[0];
  }, [wallpaper, databaseState.tagAssignments]);

  /* Theater Mode handles its own keyboard shortcuts. */
  useEffect(() => {
    if (isTheaterOpen || !canTraverse) return;

    function handleKeyDown(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || target?.isContentEditable)
        return;

      if (e.key === "ArrowLeft") {
        e.preventDefault();
        goPrev();
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        goNext();
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isTheaterOpen, canTraverse, goPrev, goNext]);

  if (!wallpaper) {
    return (
      <div className="flex flex-col items-center justify-center py-32 text-center">
        <Icon name="broken_image" className="mb-4 text-[48px] text-slate-700" />
        <p className="text-sm font-semibold text-slate-400">
          Wallpaper not found
        </p>
        <button
          onClick={() => navigate("/gallery")}
          className="mt-4 rounded border border-slate-800 px-4 py-1.5 text-xs text-slate-400 hover:text-white transition-colors"
        >
          Back to Gallery
        </button>
      </div>
    );
  }

  const variants = detailVariants(wallpaper);
  const activeVariant =
    variants.find((v) => v.id === activeVariantId) ?? variants[0];

  const originalVariantId = variants[0]?.id;
  const heroPath =
    !activeVariant || activeVariant.id === originalVariantId
      ? wallpaperFullSrc(wallpaper)
      : activeVariant.thumbnailUrl;
  const activeImage = toDisplaySrc(heroPath);
  const heroIsVideo = isVideoMedia(heroPath);
  const reflectionSrc = heroIsVideo
    ? toDisplaySrc(wallpaperGridSrc(wallpaper))
    : activeImage;

  /* Theater walks the filtered gallery when the sequence has multiple items;
     otherwise falls back to this wallpaper's variant family. */
  const useGalleryTheater = canTraverse;
  const theaterItems: TheaterModeItem[] = useGalleryTheater
    ? sequenceIds
        .map((seqId) => getWallpaper(seqId))
        .filter((w): w is NonNullable<typeof w> => w != null)
        .map((w) => ({
          id: w.id,
          src: wallpaperFullSrc(w),
          label: w.title,
          wallpaperId: w.id,
        }))
    : variants.map((v) => ({
        id: v.id,
        src:
          v.id === originalVariantId
            ? wallpaperFullSrc(wallpaper)
            : v.thumbnailUrl,
        label: v.label,
        wallpaperId: wallpaper.id,
      }));

  const theaterInitialIndex = useGalleryTheater
    ? Math.max(
        0,
        theaterItems.findIndex((item) => item.id === wallpaper.id),
      )
    : Math.max(
        0,
        variants.findIndex((v) => v.id === activeVariantId),
      );

  const handleEnterTheater = () => {
    setIsTheaterOpen(true);
    pushLog(
      "SYS",
      useGalleryTheater
        ? `Entered theater mode — ${setLabel} (${sequencePosition} of ${sequenceTotal}).`
        : `Entered theater mode for "${wallpaper.title}".`,
    );
  };

  function handleTheaterIndexChange(_index: number, item: TheaterModeItem) {
    if (useGalleryTheater) {
      navigate(`/gallery/${item.id}`, {
        state: { galleryTraversal: traversal },
        replace: true,
      });
    } else {
      setActiveVariantId(item.id);
    }
  }

  return (
    <>
      {/* Counteract AppLayout px-6 py-6 to go edge-to-edge */}
      <div className="flex -m-6" style={{ minHeight: "calc(100vh - 56px)" }}>
        {/* Media preview */}
        <div
          className="relative flex flex-1 items-center justify-center overflow-hidden"
          style={{ background: "#020617" }}
        >
          {/* Back button */}
          <button
            onClick={() => navigate("/gallery")}
            className="absolute left-5 top-5 z-20 flex items-center gap-2 rounded border border-slate-800 bg-black/50 px-3 py-1.5 text-xs font-medium text-slate-400 backdrop-blur-sm transition-colors hover:border-slate-700 hover:text-white"
          >
            <Icon name="arrow_back" className="text-[15px]" />
            Gallery
          </button>

          {/* Filtered-set position pill */}
          <div className="absolute left-1/2 top-5 z-20 -translate-x-1/2 rounded-full border border-slate-800/80 bg-black/55 px-3.5 py-1.5 backdrop-blur-sm">
            <span className="font-mono text-[11px] font-medium tracking-wide text-slate-300">
              Image {sequencePosition} of {sequenceTotal}
            </span>
            <span className="mx-2 text-slate-600">·</span>
            <span className="text-[10px] uppercase tracking-widest text-slate-500">
              {setLabel}
            </span>
          </div>

          {/* Ambient glow */}
          <div
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                "radial-gradient(ellipse 80% 55% at 50% 45%, rgba(19,91,236,0.16) 0%, rgba(19,91,236,0.04) 45%, transparent 70%)",
            }}
          />

          {/* Prev chevron */}
          {canTraverse && (
            <button
              type="button"
              onClick={goPrev}
              disabled={!prevId}
              aria-label="Previous wallpaper in filtered set"
              className="absolute left-3 top-1/2 z-20 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full border border-slate-700/80 bg-black/45 text-slate-300 backdrop-blur-sm transition-all hover:border-slate-500 hover:bg-black/70 hover:text-white disabled:pointer-events-none disabled:opacity-20"
            >
              <Icon name="chevron_left" className="text-[28px]" />
            </button>
          )}

          {/* Next chevron */}
          {canTraverse && (
            <button
              type="button"
              onClick={goNext}
              disabled={!nextId}
              aria-label="Next wallpaper in filtered set"
              className="absolute right-3 top-1/2 z-20 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full border border-slate-700/80 bg-black/45 text-slate-300 backdrop-blur-sm transition-all hover:border-slate-500 hover:bg-black/70 hover:text-white disabled:pointer-events-none disabled:opacity-20"
            >
              <Icon name="chevron_right" className="text-[28px]" />
            </button>
          )}

          {/* Image + reflection column */}
          <div className="relative z-10 flex w-[85%] flex-col">
            {/* Main display */}
            <div className="relative">
              <SafeMediaFrame
                obfuscate={obfuscate}
                className="w-full overflow-hidden rounded-xl border border-white/[0.04]"
              >
                {heroIsVideo ? (
                  <video
                    key={activeImage}
                    src={activeImage}
                    autoPlay
                    loop
                    muted
                    playsInline
                    className="max-h-[70vh] w-full object-contain transition-all duration-500"
                    style={{
                      boxShadow:
                        "0 0 0 1px rgba(255,255,255,0.03), 0 32px 64px -12px rgba(0,0,0,0.95), 0 0 120px -20px rgba(19,91,236,0.22)",
                    }}
                  />
                ) : (
                  <img
                    key={activeImage}
                    src={activeImage}
                    alt={wallpaper.title}
                    className="max-h-[70vh] w-full object-contain transition-all duration-500"
                    style={{
                      boxShadow:
                        "0 0 0 1px rgba(255,255,255,0.03), 0 32px 64px -12px rgba(0,0,0,0.95), 0 0 120px -20px rgba(19,91,236,0.22)",
                    }}
                  />
                )}
              </SafeMediaFrame>

              <button
                type="button"
                onClick={handleEnterTheater}
                aria-label="Enter theater mode"
                className="absolute inset-0 z-[15] flex items-center justify-center rounded-xl bg-black/0 opacity-0 transition-all duration-300 hover:bg-black/30 hover:opacity-100 focus-visible:opacity-100 focus:outline-none"
              >
                <span className="flex h-14 w-14 items-center justify-center rounded-full border border-white/15 bg-black/60 text-white shadow-lg backdrop-blur-sm">
                  <Icon name="fullscreen" className="text-[26px]" />
                </span>
              </button>
            </div>

            {/* Reflection */}
            <div
              style={{
                height: 52,
                overflow: "hidden",
                opacity: 0.22,
                WebkitMaskImage:
                  "linear-gradient(to bottom, rgba(0,0,0,0.9) 0%, transparent 100%)",
                maskImage:
                  "linear-gradient(to bottom, rgba(0,0,0,0.9) 0%, transparent 100%)",
              }}
            >
              <img
                src={reflectionSrc}
                aria-hidden
                style={{
                  width: "100%",
                  aspectRatio: "16 / 9",
                  objectFit: "cover",
                  display: "block",
                  transform: "scaleY(-1)",
                }}
              />
            </div>
          </div>

          {/* Variant label floating at bottom center */}
          <div className="absolute bottom-5 left-1/2 -translate-x-1/2 z-20 flex items-center gap-2 rounded-full border border-slate-800 bg-black/60 px-4 py-1.5 backdrop-blur-sm">
            <Icon name="layers" className="text-[13px] text-primary" />
            <span className="text-[11px] font-semibold text-slate-300">
              {activeVariant.label}
            </span>
            <span className="mx-1 text-slate-700">·</span>
            <span className="font-mono text-[10px] text-slate-500">
              {activeVariant.resolution}
            </span>
          </div>
        </div>

        {/* Metadata and actions */}
        <div
          className="scrollbar-thin scrollbar-thumb-surface-container-highest/50 hover:scrollbar-thumb-primary/50 scrollbar-track-transparent flex w-[30%] min-w-[250px] shrink-0 flex-col overflow-y-auto border-l border-slate-800/60"
          style={{ background: "#0c0e16" }}
        >
          <div className="flex min-w-0 flex-col gap-6 p-6">
            <div>
              <h1 className="min-w-0 break-words text-lg font-bold leading-tight text-on-surface">
                {wallpaper.title}
              </h1>
              <p className="mt-1 font-mono text-[10px] text-slate-500">
                Added {formatMediaDate(wallpaper.dateAdded)}
              </p>
              <div className="mt-3 flex min-w-0 flex-wrap gap-1.5">
                {wallpaper.tags.map((tag) => (
                  <span
                    key={tag}
                    className="max-w-full break-all rounded border border-primary-container/20 bg-primary-container/10 px-2 py-0.5 font-mono text-[10px] font-medium text-primary"
                  >
                    {tag}
                  </span>
                ))}
              </div>
            </div>

            {heroIsVideo ? (
              <p>Only still images can be set as wallpaper.</p>
            ) : wallpaper.needsReview ? (
              <button
                className="rounded border border-primary/40 p-3 text-sm text-primary"
                onClick={() => navigate("/queue")}
              >
                Review in Inbox before applying
              </button>
            ) : (
              <SetActiveDisplayMenu
                variant="detail"
                wallpaperId={wallpaper.id}
                wallpaperTitle={wallpaper.title}
                isActive={isActiveDisplay}
                onApplied={(label) => {
                  setIsActiveDisplay(true);
                  pushLog("SYS", `${label} → "${wallpaper.title}".`);
                }}
                onError={(message) => {
                  pushLog("WARN", `Failed to set wallpaper: ${message}`);
                }}
              />
            )}

            <div className="grid gap-2">
              <button
                onClick={() => toggleFavorite(wallpaper.id)}
                className={`flex flex-col items-center gap-1.5 rounded-lg border py-3 transition-colors ${
                  wallpaper.isFavorite
                    ? "border-amber-600/40 bg-amber-900/10 text-amber-400 hover:border-amber-600/60 hover:bg-amber-900/20"
                    : "border-slate-800 bg-surface-container text-slate-400 hover:border-slate-700 hover:bg-surface-container-high hover:text-white"
                }`}
              >
                <Icon
                  name="star"
                  fill={wallpaper.isFavorite}
                  className="text-[20px]"
                />
                <span className="text-[10px] font-medium">
                  {wallpaper.isFavorite ? "Favorited" : "Favorite"}
                </span>
              </button>
            </div>

            <div>
              <SectionHeading>Technical Specs</SectionHeading>
              <div className="grid grid-cols-3 gap-2">
                <SpecCell label="File Size" value={wallpaper.fileSize} />
                <SpecCell
                  label="Resolution"
                  value={wallpaper.resolution.replace("×", " ×\n")}
                />
                <SpecCell label="Aspect" value={wallpaper.aspectRatio} />
              </div>
            </div>

            <div>
              <SectionHeading>
                Image Family &middot; {variants.length}{" "}
                {variants.length === 1 ? "Version" : "Versions"}
              </SectionHeading>

              <div className="scrollbar-thin scrollbar-thumb-surface-container-highest/50 scrollbar-track-transparent flex gap-2 overflow-x-auto pb-1">
                {variants.map((v) => (
                  <VariantTile
                    key={v.id}
                    variant={v}
                    active={v.id === activeVariantId}
                    onClick={() => setActiveVariantId(v.id)}
                  />
                ))}
              </div>

              {/* Active variant file size */}
              <p className="mt-3 font-mono text-[10px] text-slate-600">
                {activeVariant.fileSize} &nbsp;·&nbsp;{" "}
                {activeVariant.resolution}
              </p>
            </div>

            {generationAssignment?.generationMetadata && (
              <PromptInspector
                metadata={generationAssignment.generationMetadata}
                wallpaperTitle={wallpaper.title}
              />
            )}

            <div className="border-t border-slate-800 pt-4">
              <div className="flex items-center justify-between text-[10px] text-slate-600">
                <span className="flex items-center gap-1.5">
                  <Icon name="schedule" className="text-[12px]" />
                  {formatMediaDate(wallpaper.dateAdded)}
                </span>
                <span className="flex items-center gap-1.5">
                  <Icon name="image" className="text-[12px]" />
                  {wallpaper.aspectRatio}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {isTheaterOpen && (
        <TheaterMode
          items={theaterItems}
          index={theaterInitialIndex}
          contextLabel={useGalleryTheater ? setLabel : undefined}
          onClose={() => setIsTheaterOpen(false)}
          onIndexChange={handleTheaterIndexChange}
        />
      )}
    </>
  );
}
