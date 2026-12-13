/** The dialog owns confirmation. Controls keep their own native activation. */
export function inboxKey(
  event: Pick<
    KeyboardEvent,
    | "key"
    | "defaultPrevented"
    | "repeat"
    | "isComposing"
    | "ctrlKey"
    | "metaKey"
    | "altKey"
    | "shiftKey"
  >,
  scope: "inbox" | "dialog" | "outside",
  interactive: boolean,
  pending: boolean,
) {
  if (
    scope === "outside" ||
    pending ||
    event.defaultPrevented ||
    event.repeat ||
    event.isComposing ||
    event.ctrlKey ||
    event.metaKey ||
    event.altKey ||
    event.shiftKey
  )
    return;
  if (scope === "dialog" && event.key === "Escape") return "cancel";
  if (interactive) return;
  if (scope === "dialog") return event.key === "Enter" ? "confirm" : undefined;
  if (event.key === "Enter") return "approve";
  if (event.key === "Delete" || event.key === "Backspace") return "ask";
  if (/^[1-5]$/.test(event.key)) return Number(event.key);
}

export function isMediaControl(target: EventTarget | null) {
  return (
    target instanceof Element &&
    !!target.closest("video[controls], audio[controls]")
  );
}

export function isControl(target: EventTarget | null) {
  return (
    target instanceof Element &&
    (isMediaControl(target) ||
      !!target.closest(
        'button, input, select, textarea, a, summary, [contenteditable], [role="button"], [role="link"], [role="menuitem"], [tabindex]:not([tabindex="-1"])',
      ))
  );
}
