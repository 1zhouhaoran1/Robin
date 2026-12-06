import { BoxRenderable, ScrollBoxRenderable, TextRenderable, type CliRenderer, type KeyEvent } from "@opentui/core";
import type { MergePreview, MergeRecord, Track } from "../../api/tracks";
import { palette } from "../../tui/theme";
import { describeError, type LibraryController } from "./library-state";
import { createTrackPicker } from "./track-picker";

function describeRecord(label: string, record: MergeRecord): string {
  const { track, album, genre, durationMs, isrc, playlistEntries, listeningEvents, sources } = record;
  const metadata = [
    album && `Album: ${album}`, genre && `Genre: ${genre}`,
    durationMs === null ? null : `Duration: ${durationMs} ms`, isrc && `ISRC: ${isrc}`,
  ].filter(Boolean);
  return [
    `${label}: ${track.title} — ${track.artist}`,
    `${track.id} · ${track.createdAt}`,
    ...(metadata.length ? [metadata.join(" · ")] : []),
    `Favorite: ${track.favorite ? "yes" : "no"} · Playlist entries: ${playlistEntries} · Listens: ${listeningEvents} · Sources: ${sources}`,
  ].join("\n");
}

export function createMergeScreen(renderer: CliRenderer, controller: LibraryController, onClose: () => void) {
  const root = new BoxRenderable(renderer, { flexDirection: "column", flexGrow: 1, minHeight: 0, visible: false });
  const heading = new TextRenderable(renderer, { content: "Merge two library tracks", fg: palette.ink, flexShrink: 0 });
  const picker = createTrackPicker(renderer, controller.tracks, "merge", (other) => {
    if (first) void review(first.id, other.id);
  });
  const scroll = new ScrollBoxRenderable(renderer, { flexGrow: 1, flexBasis: 0, minHeight: 0, scrollX: false, visible: false });
  const detail = new TextRenderable(renderer, { fg: palette.ink, wrapMode: "word" });
  const help = new TextRenderable(renderer, { fg: palette.muted, flexShrink: 0, wrapMode: "word" });
  scroll.add(detail);
  root.add(heading);
  root.add(picker.root);
  root.add(scroll);
  root.add(help);

  let first: Track | undefined;
  let preview: MergePreview | undefined;
  let generation = 0;
  let committing = false;

  async function review(keep: string, remove: string) {
    const current = ++generation;
    preview = undefined;
    renderer.currentFocusedRenderable?.blur();
    picker.hide();
    scroll.visible = true;
    detail.content = "Loading merge preview…";
    help.content = "Esc: cancel";
    try {
      const result = await controller.tracks.previewMerge(keep, remove);
      if (current !== generation) return;
      preview = result;
      const favorite = result.keep.track.favorite || result.remove.track.favorite;
      const { playlistEntries, listeningEvents } = result.remove;
      detail.content = [
        describeRecord("Keep", result.keep), describeRecord("Remove", result.remove),
        `Result: ${favorite ? "favorite" : "not a favorite"}. Keep the selected metadata and all ${result.keep.sources + result.remove.sources} platform sources.`,
        `Relink ${playlistEntries} playlist ${playlistEntries === 1 ? "entry" : "entries"} in place, preserving order and repeated positions.`,
        `Relink ${listeningEvents} listening ${listeningEvents === 1 ? "event" : "events"}, preserving recorded titles, artists and times.`,
      ].join("\n\n");
      scroll.scrollTo(0);
      help.content = "y: confirm  Esc: cancel  s: swap  ↑↓ scroll";
    } catch (error) {
      if (current === generation) detail.content = describeError(error);
    }
  }

  async function confirm(result: MergePreview) {
    committing = true;
    const current = generation;
    preview = undefined;
    help.content = "Merging…";
    try {
      await controller.confirmMerge(result.keep.track.id, result.remove.track.id, result.version);
      if (current === generation) onClose();
    } finally {
      committing = false;
    }
  }

  return {
    root,
    open(track: Track) {
      first = track;
      root.visible = true;
      scroll.visible = false;
      picker.open(`Select a duplicate of ${track.title} — ${track.artist}`, renderer.width - 2, track.id);
      help.content = "Enter: review pair  Esc: cancel  /: search  PgUp/PgDn: page";
    },
    hide() {
      generation++;
      picker.hide();
      root.visible = false;
      preview = undefined;
      first = undefined;
    },
    resize() { picker.resize(renderer.width - 2); },
    key(key: KeyEvent) {
      if (committing) { key.preventDefault(); return; }
      if (key.name === "escape") {
        key.preventDefault();
        onClose();
      } else if (picker.root.visible) {
        if (picker.key(key.name)) key.preventDefault();
      } else {
        key.preventDefault();
        if (key.ctrl || key.meta || key.option || key.shift || key.super || key.hyper) return;
        if (key.name === "up" || key.name === "down") scroll.scrollBy(key.name === "up" ? -1 : 1);
        if (!preview || key.repeated) return;
        if (key.name === "s") void review(preview.remove.track.id, preview.keep.track.id);
        if (key.name === "y") void confirm(preview);
      }
    },
  };
}
