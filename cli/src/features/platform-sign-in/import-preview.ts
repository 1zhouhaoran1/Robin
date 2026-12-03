import type { ImportPreview, ProviderPlaylist, ProviderPlaylistTracks } from "../../api/provider-playlists";
import { palette } from "../../tui/theme";

const actions = { new: "Add track", duplicate: "Reuse track", uncertain: "Hold for review", invalid: "Skip entry" };
const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/** Wrap detail fields so long titles, opaque IDs and reasons can be read in a narrow terminal. */
function wrap(text: string, width: number): string[] {
  const lines: string[] = [];
  let line = "";
  let used = 0;
  for (const { segment } of graphemes.segment(text)) {
    const cells = Bun.stringWidth(segment);
    if (line && used + cells > width) {
      lines.push(line);
      line = "";
      used = 0;
    }
    line += segment;
    used += cells;
  }
  return [...lines, line];
}

export function createImportReview(playlist: ProviderPlaylist, source: ProviderPlaylistTracks, plan: ImportPreview) {
  if (plan.entries.length !== source.items.length) throw new Error("Incomplete import plan");
  const counts = { new: 0, duplicate: 0, uncertain: 0, invalid: 0 };
  for (const entry of plan.entries) counts[entry.category]++;
  let index = 0;
  let pageSize = 1;
  let detail = false;
  let scroll = 0;
  let maxScroll = 0;

  function lines(width: number, height: number) {
    const heading = { text: "Import preview · " + playlist.name, color: palette.accent };
    const entry = plan.entries[index];
    const track = source.items[index];
    if (detail && entry && track) {
      const match = entry.localMatch;
      const fields = [
        `#${index + 1} · ${entry.category} · ${actions[entry.category]}`,
        entry.reason,
        "Title: " + track.title, "Artists: " + track.artists.join(", "), "Source ID: " + track.id,
        ...(track.album === null ? [] : ["Album: " + track.album]),
        ...(track.durationMs === null ? [] : [`Duration: ${track.durationMs} ms`]),
        ...(entry.sourcePosition === null ? [] : [`See source entry #${entry.sourcePosition}.`]),
        ...(match ? ["Library: " + match.title + " · " + match.artist, "Local ID: " + match.id,
          ...(match.album === null ? [] : ["Local album: " + match.album]),
          ...(match.durationMs === null ? [] : [`Local duration: ${match.durationMs} ms`])] : []),
      ].flatMap((field) => wrap(field, width));
      pageSize = Math.max(1, height - 2);
      maxScroll = Math.max(0, fields.length - pageSize);
      scroll = Math.min(scroll, maxScroll);
      return [heading, ...fields.slice(scroll, scroll + pageSize).map((text) => ({ text })),
        { text: "↑/↓ Scroll  Esc Plan", color: palette.muted }];
    }

    const header: { text: string; color?: string }[] = [heading, { text: "Local library · Create ordered copy" },
      { text: `New ${counts.new} · Duplicate ${counts.duplicate}` },
      { text: `Uncertain ${counts.uncertain} · Invalid ${counts.invalid}` }];
    if (!source.complete) {
      const warning = `Partial: ${source.items.length} of ${source.total} · ${source.warning.message}`;
      header.push(...wrap(warning, width).slice(0, Math.max(1, height - header.length - 2))
        .map((text) => ({ text, color: palette.problem })));
    }
    pageSize = Math.max(1, height - header.length - 1);
    const offset = Math.max(0, Math.min(Math.floor(index / pageSize) * pageSize, plan.entries.length - pageSize));
    return [...header, ...plan.entries.slice(offset, offset + pageSize).map((item, i) => ({
      text: `${offset + i === index ? "> " : "  "}${offset + i + 1}. ${actions[item.category]} · ${source.items[offset + i]!.title}`,
      color: offset + i === index ? palette.accent : palette.ink,
    })), ...(plan.entries.length ? [] : [{ text: source.complete ? "Empty playlist." : "No available entries." }]),
    { text: "↑/↓ Move  Enter Details  Esc Cancel", color: palette.muted }];
  }

  function key(name: string): boolean {
    if (detail && name === "escape") detail = false;
    else if (!detail && name === "return" && plan.entries.length) { detail = true; scroll = 0; }
    else {
      const step = name === "up" ? -1 : name === "down" ? 1 : name === "pageup" ? -pageSize : name === "pagedown" ? pageSize : 0;
      if (!step) return false;
      if (detail) scroll = Math.max(0, Math.min(maxScroll, scroll + step));
      else index = Math.max(0, Math.min(plan.entries.length - 1, index + step));
    }
    return true;
  }

  return { lines, key };
}
