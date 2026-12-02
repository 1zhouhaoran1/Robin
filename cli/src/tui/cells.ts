const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/** Fits one display line without cutting a wide or combining character in half. */
export function fitCells(text: string, width: number): string {
  const line = text.replace(/[\u0000-\u001f\u007f-\u009f]/g, " ");
  if (width < 1) return "";
  if (Bun.stringWidth(line) <= width) return line;
  let used = 0;
  let visible = "";
  for (const { segment } of graphemes.segment(line)) {
    const cells = Bun.stringWidth(segment);
    if (used + cells >= width) break;
    visible += segment;
    used += cells;
  }
  return visible + "…";
}
