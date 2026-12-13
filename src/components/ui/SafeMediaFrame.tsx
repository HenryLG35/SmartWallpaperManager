import { useState, type ReactNode } from "react";
import { Icon } from "@/components/ui/Icon";

interface SafeMediaFrameProps {
  /** When true, blur + lock until the user reveals. */
  obfuscate: boolean;
  className?: string;
  /** Extra classes applied to the media wrapper (image receives blur). */
  mediaClassName?: string;
  children: ReactNode;
}

/**
 * Wraps media with Safe Mode obfuscation: blur-2xl + brightness-50,
 * centered lock, and an eye control to temporarily reveal (click / hold).
 */
export function SafeMediaFrame({
  obfuscate,
  className = "",
  mediaClassName = "",
  children,
}: SafeMediaFrameProps) {
  const [revealed, setRevealed] = useState(false);
  const blurred = obfuscate && !revealed;

  return (
    <div className={`relative overflow-hidden ${className}`}>
      <div
        className={`h-full w-full transition-[filter] duration-300 ${mediaClassName} ${
          blurred ? "blur-2xl brightness-50 scale-105" : ""
        }`}
      >
        {children}
      </div>

      {obfuscate && !revealed && (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-black/25">
          <span className="flex h-12 w-12 items-center justify-center rounded-full border border-white/15 bg-black/55 text-white/80 backdrop-blur-sm">
            <Icon name="lock" className="text-[22px]" />
          </span>
        </div>
      )}

      {obfuscate && (
        <button
          type="button"
          aria-label={
            revealed ? "Hide sensitive content" : "Temporarily reveal"
          }
          aria-pressed={revealed}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setRevealed((v) => !v);
          }}
          onPointerDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setRevealed(true);
          }}
          onPointerUp={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setRevealed(false);
          }}
          onPointerLeave={() => setRevealed(false)}
          className="absolute bottom-2 left-2 z-20 flex h-8 w-8 items-center justify-center rounded-full border border-white/15 bg-black/60 text-white/80 backdrop-blur-sm transition-colors hover:bg-black/80 hover:text-white"
        >
          <Icon
            name={revealed ? "visibility_off" : "visibility"}
            className="text-[16px]"
          />
        </button>
      )}
    </div>
  );
}
