import { BoxRenderable, InputRenderable, InputRenderableEvents, SelectRenderable, SelectRenderableEvents,
  StyledText, TextRenderable, fg, type CliRenderer } from "@opentui/core";
import { resolve } from "node:path";
import { playlistEntryCount, type Playlist, type PlaylistsApi } from "../../api/playlists";
import type { ProviderPlaylistsApi } from "../../api/provider-playlists";
import { fitCells } from "../../tui/cells";
import { inputTheme, palette, selectTheme } from "../../tui/theme";
import { createImportReview } from "../platform-sign-in/import-preview";
import { playlistFile, readPlaylistFile, writePlaylistFile } from "./robin-json";

type ExportFile = ReturnType<typeof playlistFile>;
type Source = Awaited<ReturnType<typeof readPlaylistFile>>;
type Page =
  | { kind: "pick" }
  | { kind: "path"; data?: ExportFile }
  | { kind: "write"; path: string; data: ExportFile; replace: boolean }
  | { kind: "reading" | "saving" | "done"; message: string }
  | { kind: "error"; message: string; retry: () => void }
  | { kind: "review"; path: string; review: ReturnType<typeof createImportReview> };

export function createFileScreen(renderer: CliRenderer, local: PlaylistsApi, imports: ProviderPlaylistsApi,
  back: () => void, openPlaylist: (id: string) => void, setNavigationVisible?: (visible: boolean) => void) {
  const root = new BoxRenderable(renderer, { flexDirection: "column", width: "100%", height: "100%", visible: false });
  const heading = new TextRenderable(renderer, { fg: palette.accent, wrapMode: "none" });
  const info = new TextRenderable(renderer, { fg: palette.ink, wrapMode: "char" });
  const pathInput = new InputRenderable(renderer, { ...inputTheme, id: "robin-file-path", placeholder: "Local file path" });
  const picker = new SelectRenderable(renderer, { ...selectTheme, flexGrow: 1, showDescription: false, options: [] });
  const help = new TextRenderable(renderer, { fg: palette.muted, wrapMode: "char" });
  root.add(heading);
  root.add(info);
  root.add(pathInput);
  root.add(picker);
  root.add(help);
  let page: Page = { kind: "pick" };
  let request: AbortController | undefined;
  let pickerOrigin = false;
  let selectedPlaylistId: string | undefined;
  let notice = "";

  function paint() {
    if (!root.visible || root.isDestroyed) return;
    const width = Math.max(1, renderer.width - 2);
    heading.content = page.kind === "review" ? fitCells("Robin JSON v1 · " + page.path, width) : "Robin JSON v1";
    pathInput.visible = page.kind === "path";
    picker.visible = page.kind === "pick";
    help.content = "Esc Back";
    switch (page.kind) {
      case "pick":
        info.content = picker.options.length ? "Choose a playlist to export" : "No local playlists to export.";
        help.content = picker.options.length ? "↑/↓ Choose   Enter Export   Esc Back" : "Esc Back";
        break;
      case "path":
        info.content = page.data ? "Export “" + page.data.playlists[0].name + "” to a local file" : "Open a Robin JSON playlist file";
        help.content = notice || (page.data ? "Enter Review export   Esc Back" : "Enter Preview import   Esc Back");
        break;
      case "write": {
        const playlist = page.data.playlists[0];
        info.content = "Export “" + playlist.name + "” · " + playlistEntryCount(playlist.trackIds.length) + "\n" + page.path;
        help.content = page.replace ? "File exists. Press r to replace it, or Esc to change the path."
          : "Press y to save this file, or Esc to change the path.";
        break;
      }
      case "review": {
        const rows = page.review.lines(width, Math.max(1, renderer.height - 5));
        info.content = new StyledText(rows.map((row, i) =>
          fg("color" in row && row.color ? row.color : palette.ink)((i ? "\n" : "") + fitCells(row.text, width))));
        help.content = "";
        break;
      }
      case "error":
        info.content = page.message;
        help.content = "Enter Retry   Esc Back";
        break;
      default:
        info.content = page.message;
        if (page.kind === "saving") help.content = "";
    }
  }

  function set(next: Page) {
    page = next;
    setNavigationVisible?.(next.kind !== "path" && next.kind !== "saving");
    paint();
    if (next.kind === "path") pathInput.focus();
    else if (next.kind === "pick" && picker.options.length) picker.focus();
    else renderer.currentFocusedRenderable?.blur();
  }

  function stop() {
    request?.abort();
    request = undefined;
    if (page.kind === "review") page.review.stop();
    pathInput.blur();
    picker.blur();
    root.visible = false;
    setNavigationVisible?.(true);
  }

  function prompt(data?: ExportFile) {
    notice = "";
    set({ kind: "path", data });
  }

  function begin(message: string) {
    request?.abort();
    request = new AbortController();
    set({ kind: "reading", message });
    return request.signal;
  }

  async function choose() {
    const signal = begin("Loading local playlists…");
    try {
      const { items } = await local.list(signal);
      if (signal.aborted) return;
      picker.options = items.map((value) => ({ name: value.name, description: "", value }));
      picker.setSelectedIndex(Math.max(0, items.findIndex((playlist) => playlist.id === selectedPlaylistId)));
      set({ kind: "pick" });
    } catch {
      if (!signal.aborted) set({ kind: "error", message: "Could not load playlists.", retry: choose });
    }
  }

  async function prepare(playlist: Playlist) {
    selectedPlaylistId = playlist.id;
    const signal = begin("Reading “" + playlist.name + "”…");
    try {
      const { items } = await local.entries(playlist.id, signal);
      if (!signal.aborted) prompt(playlistFile(playlist, items));
    } catch {
      if (!signal.aborted) set({ kind: "error", message: "Could not read the selected playlist.", retry: () => void prepare(playlist) });
    }
  }

  async function preview(path: string, file?: Source) {
    if (page.kind === "review") page.review.stop();
    const signal = begin("Comparing playlist entries with your library…");
    try {
      file ??= await readPlaylistFile(path);
      if (signal.aborted) return;
      const plan = await imports.preview(null, file.source.items, AbortSignal.any([signal, AbortSignal.timeout(30_000)]));
      if (signal.aborted) return;
      const review = createImportReview(file.playlist, file.source, plan, {
        commit: imports.commit, repaint: paint, refresh: () => void preview(path, file), openPlaylist,
      });
      set({ kind: "review", path, review });
    } catch (error) {
      if (!signal.aborted) {
        prompt();
        notice = (error instanceof Error ? error.message : "Could not open the file.") + "   Enter Retry   Esc Back";
        paint();
      }
    }
  }

  picker.on(SelectRenderableEvents.ITEM_SELECTED, () => {
    const selected = picker.getSelectedOption()?.value as Playlist | undefined;
    if (page.kind === "pick" && selected) void prepare(selected);
  });
  pathInput.on(InputRenderableEvents.ENTER, () => {
    if (page.kind !== "path") return;
    if (!pathInput.value.trim()) {
      notice = "Enter a local file path.";
      paint();
      return;
    }
    const path = resolve(pathInput.value);
    if (page.data) set({ kind: "write", path, data: page.data, replace: false });
    else void preview(path);
  });

  async function save(target: Extract<Page, { kind: "write" }>) {
    const saving: Page = { kind: "saving", message: "Saving file…" };
    set(saving);
    try {
      await writePlaylistFile(target.path, target.data, target.replace);
      if (root.visible && page === saving) set({ kind: "done", message: "Saved playlist to " + target.path });
    } catch (error) {
      if (!root.visible || page !== saving) return;
      if (!target.replace && (error as NodeJS.ErrnoException).code === "EEXIST") set({ ...target, replace: true });
      else {
        prompt(target.data);
        notice = "Could not save the file. Check the path, then press Enter to review the export.";
        paint();
      }
    }
  }

  return {
    root, paint, stop,
    start(mode: "open" | "export", playlist?: Playlist) {
      root.visible = true;
      pathInput.value = "";
      pickerOrigin = mode === "export" && !playlist;
      if (playlist) void prepare(playlist);
      else if (pickerOrigin) void choose();
      else prompt();
    },
    key(name: string) {
      if (page.kind === "saving") return true;
      if (page.kind === "review" && page.review.key(name)) { paint(); return true; }
      if (page.kind === "write" && name === (page.replace ? "r" : "y")) void save(page);
      else if (page.kind === "error" && name === "return") page.retry();
      else if (name === "escape") {
        request?.abort();
        if (page.kind === "write") prompt(page.data);
        else if (page.kind === "review") { page.review.stop(); prompt(); }
        else if (page.kind === "path" && pickerOrigin) void choose();
        else back();
      } else return false;
      return true;
    },
  };
}
