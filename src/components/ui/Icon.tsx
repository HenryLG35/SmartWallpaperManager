interface IconProps {
  name: string;
  fill?: boolean;
  className?: string;
}

/**
 * Thin wrapper around Material Symbols Outlined.
 * Pass `fill` to render the filled variant of an icon.
 */
export function Icon({ name, fill = false, className = "" }: IconProps) {
  return (
    <span
      className={`material-symbols-outlined leading-none select-none ${className}`}
      style={{
        fontVariationSettings: fill
          ? '"FILL" 1, "wght" 400, "GRAD" 0, "opsz" 24'
          : '"FILL" 0, "wght" 400, "GRAD" 0, "opsz" 24',
      }}
    >
      {name}
    </span>
  );
}
