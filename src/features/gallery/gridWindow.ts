/** Reserve full scroll height, with two rows of overscan in either direction. */
export function gridWindow(
  count: number,
  width: number,
  offset: number,
  viewport: number,
) {
  const gap = 16;
  const columns = Math.max(1, Math.floor((width + gap) / 280));
  const rowHeight =
    (((width - gap * (columns - 1)) / columns - 2) * 5) / 8 + 2 + gap;
  const rows = Math.ceil(count / columns);
  const first = Math.max(
    0,
    Math.min(rows - 1, Math.floor(offset / rowHeight) - 2),
  );
  const end = Math.min(
    rows,
    Math.max(first + 1, Math.ceil((offset + viewport) / rowHeight) + 2),
  );
  return {
    columns,
    start: first * columns,
    end: end * columns,
    top: first * rowHeight,
    bottom: (rows - end) * rowHeight,
  };
}
