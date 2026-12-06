import {
  BoxRenderable,
  InputRenderable,
  InputRenderableEvents,
  RenderableEvents,
  SelectRenderable,
  TextRenderable,
  type CliRenderer,
  type KeyEvent,
  type Renderable,
} from "@opentui/core";
import { inputTheme, palette, selectTheme } from "../../tui/theme";
import { LocalApiProblem } from "../../api/client";
import type { ListeningHistoryApi } from "../../api/listening-history";
import type { Track } from "../../api/tracks";
import type { LibraryController, LibrarySnapshot } from "./library-state";
import { createMergeScreen } from "./merge-screen";

export interface LibraryScreenOptions {
  readonly onQuit?: () => void;
  readonly onBack?: () => void;
  readonly history?: { readonly api: ListeningHistoryApi; readonly open: () => void };
}

export interface LibraryScreen {
  readonly root: BoxRenderable;
  show(): void;
  hide(): void;
  destroy(): void;
}

const COLOR_HEADING = palette.ink;
const COLOR_HELP = palette.muted;
const COLOR_NOTICE = palette.positive;
const COLOR_PROBLEM = palette.problem;
const COLOR_BORDER = palette.rule;

/**
 * Binds the library view state to OpenTUI renderables.
 *
 *   Library - 2 tracks
 *   Search [____________________]
 *   ▶ ♥ River Bend
 *     The Lanterns
 *     Midnight Walk
 *     North Harbor
 *   ┌ Add a track ────────────────┐
 *   │ Title  [__________]         │
 *   │ Artist [__________]         │
 *   └─────────────────────────────┘
 *   Added "River Bend" by The Lanterns.
 *
 * OpenTUI core leaves focus traversal to the application, so Tab and Shift+Tab cycle
 * through list, search, title and artist here. From the list, `a` opens the add form,
 * `e` edits the selected track, `f` toggles its favorite state, `d` prompts for
 * confirmation with `y`, and `/` focuses the search box. Page Up and Page Down
 * switch pages. Inside the form, Enter moves from title to artist and submits from
 * artist. Escape cancels back to the list. `l` records a listen and `h` opens history.
 * `r` reloads and `q` quits from the list.
 */
export function createLibraryScreen(
  renderer: CliRenderer,
  controller: LibraryController,
  options: LibraryScreenOptions = {},
): LibraryScreen {
  const heading = new TextRenderable(renderer, { id: "library-heading", content: "Library", fg: COLOR_HEADING });
  const searchInput = new InputRenderable(renderer, { ...inputTheme, id: "track-search", placeholder: "Search title or artist", maxLength: 200 });
  const list = new SelectRenderable(renderer, {
    ...selectTheme,
    id: "track-list",
    flexGrow: 1,
    minHeight: 3,
    options: [],
    showDescription: true,
    showSelectionIndicator: true,
  });
  const titleInput = new InputRenderable(renderer, { ...inputTheme, id: "track-title", placeholder: "Title", maxLength: 200 });
  const artistInput = new InputRenderable(renderer, { ...inputTheme, id: "track-artist", placeholder: "Artist", maxLength: 200 });
  const form = new BoxRenderable(renderer, {
    id: "add-track",
    border: true,
    title: "Add a track",
    titleColor: COLOR_BORDER,
    borderColor: COLOR_BORDER,
    flexDirection: "column",
    marginTop: 1,
  });
  form.add(titleInput);
  form.add(artistInput);
  const status = new TextRenderable(renderer, { id: "library-status", content: "" });
  const help = new TextRenderable(renderer, {
    id: "library-help",
    content: "a: add  e: edit  d: delete  f: favorite  m: merge  /: search  r: refresh  q: quit" +
      (options.history === undefined ? "" : "\nl: record listen  h: listening history"),
    fg: COLOR_HELP,
  });

  const pageHelp = new TextRenderable(renderer, { id: "library-page-help", content: "", fg: COLOR_HELP });
  pageHelp.visible = false;

  const root = new BoxRenderable(renderer, {
    id: "library-screen",
    flexDirection: "column",
    width: "100%",
    height: "100%",
    padding: 1,
  });
  const browse = new BoxRenderable(renderer, { flexDirection: "column", flexGrow: 1, minHeight: 0 });
  const merge = createMergeScreen(renderer, controller, () => {
    merge.hide();
    browse.visible = true;
    list.focus();
  });
  root.add(browse);
  root.add(merge.root);
  browse.add(heading);
  browse.add(searchInput);
  browse.add(list);
  browse.add(pageHelp);
  browse.add(form);
  browse.add(status);
  browse.add(help);

  let renderedOffset = 0;
  let pendingDelete: Track | null = null;
  let deleting = false;
  let recording = false;
  /** The track being edited, or null when the form adds a new track. */
  let editing: Track | null = null;

  function selectedTrack(): Track | null {
    const option = list.getSelectedOption();
    return option ? (option.value as Track) : null;
  }

  function render(snapshot: LibrarySnapshot): void {
    if (root.isDestroyed || renderer.isDestroyed) return;
    heading.content =
      snapshot.query !== ""
        ? snapshot.total === 0
          ? `Search "${snapshot.query}" - no matches`
          : `Search "${snapshot.query}" - ${snapshot.total} match${snapshot.total === 1 ? "" : "es"}`
        : snapshot.total === 0
          ? "Library - no tracks yet"
          : `Library - ${snapshot.total} track${snapshot.total === 1 ? "" : "s"}`;

    // A new page starts at its first track. On reload, keep the current selection if possible.
    const samePage = renderedOffset === snapshot.offset;
    const previous = samePage ? selectedTrack() : null;
    const previousIndex = samePage ? list.getSelectedIndex() : 0;
    renderedOffset = snapshot.offset;
    list.options = snapshot.tracks.map((track) => ({
      name: `${track.favorite ? "♥ " : ""}${track.title}`,
      description: track.artist,
      value: track,
    }));
    const keptIndex = previous === null ? -1 : snapshot.tracks.findIndex((track) => track.id === previous.id);
    list.setSelectedIndex(keptIndex >= 0 ? keptIndex : Math.min(previousIndex, Math.max(snapshot.tracks.length - 1, 0)));

    pageHelp.visible = snapshot.offset > 0 || snapshot.total > snapshot.tracks.length;
    if (pageHelp.visible) {
      const start = snapshot.offset + 1;
      const end = snapshot.offset + snapshot.tracks.length;
      pageHelp.content = `${start}-${end} of ${snapshot.total}  PgUp/PgDn: change page`;
    }

    if (snapshot.loading || selectedTrack()?.id !== pendingDelete?.id) pendingDelete = null;
    if (pendingDelete !== null) {
      status.content = `y: confirm  Esc: cancel\nDelete from library and all local playlists\n"${pendingDelete.title}"`;
      status.fg = COLOR_PROBLEM;
    } else if (snapshot.loading) {
      status.content = "Loading the library...";
      status.fg = COLOR_HELP;
    } else if (snapshot.problem !== null) {
      status.content = snapshot.problem;
      status.fg = COLOR_PROBLEM;
    } else if (snapshot.notice !== null) {
      status.content = snapshot.notice;
      status.fg = COLOR_NOTICE;
    } else {
      status.content = "";
    }
    renderer.requestRender();
  }

  function cancelDelete(): void {
    if (pendingDelete === null) return;
    pendingDelete = null;
    render(controller.snapshot);
  }
  list.on(RenderableEvents.BLURRED, cancelDelete);

  function resetForm(): void {
    editing = null;
    form.title = "Add a track";
    titleInput.value = "";
    artistInput.value = "";
  }

  let submitting = false;
  async function submit(): Promise<void> {
    if (submitting) return;
    submitting = true;
    try {
      const input = { title: titleInput.value, artist: artistInput.value };
      const result = editing === null ? await controller.addTrack(input) : await controller.updateTrack(editing.id, input);
      if (root.isDestroyed || renderer.isDestroyed) return;
      if (result.ok) {
        resetForm();
        list.focus();
      } else if (result.error instanceof LocalApiProblem) {
        // Move the cursor to the first field the service complained about.
        if (result.error.fieldError("title") !== undefined) titleInput.focus();
        else if (result.error.fieldError("artist") !== undefined) artistInput.focus();
      }
    } finally {
      submitting = false;
    }
  }

  titleInput.on(InputRenderableEvents.ENTER, () => artistInput.focus());
  artistInput.on(InputRenderableEvents.ENTER, () => void submit());
  searchInput.on(InputRenderableEvents.ENTER, () => {
    list.focus();
    void controller.search(searchInput.value);
  });

  /** Tab order: list, search, title, artist. Wraps around in both directions. */
  const focusOrder: Renderable[] = [list, searchInput, titleInput, artistInput];
  function cycleFocus(backwards: boolean): void {
    const current = renderer.currentFocusedRenderable;
    const index = current === null ? -1 : focusOrder.indexOf(current);
    const next = (index + (backwards ? -1 : 1) + focusOrder.length) % focusOrder.length;
    focusOrder[next]?.focus();
  }

  const onKeypress = (key: KeyEvent): void => {
    if (!root.visible || root.isDestroyed || key.defaultPrevented) return;
    if (merge.root.visible) { merge.key(key); return; }
    const focused = renderer.currentFocusedRenderable;
    const typing = focused === titleInput || focused === artistInput;

    const plainKey = !key.ctrl && !key.meta && !key.option && !key.shift && !key.super && !key.hyper;
    if (pendingDelete !== null) {
      // Holding the shortcut can send repeated d events, including on legacy terminals.
      if (focused === list && plainKey && key.name === "d") {
        key.preventDefault();
        return;
      }
      const target = pendingDelete;
      cancelDelete();
      if (focused === list && plainKey && (key.name === "y" || key.name === "escape")) {
        key.preventDefault();
        if (key.name === "y" && !key.repeated && !controller.snapshot.loading && selectedTrack()?.id === target.id) {
          deleting = true;
          void controller.deleteTrack(target.id).finally(() => { deleting = false; });
        }
        return;
      }
    }

    if (key.name === "tab") {
      key.preventDefault();
      cycleFocus(key.shift === true);
      return;
    }
    if (typing) {
      if (key.name === "escape") {
        key.preventDefault();
        resetForm();
        list.focus();
        render(controller.snapshot);
      }
      return;
    }
    if (focused === searchInput) {
      if (key.name === "escape") {
        key.preventDefault();
        searchInput.value = "";
        list.focus();
        void controller.search("");
      }
      return;
    }

    if (key.name === "a") {
      key.preventDefault();
      controller.dismissMessages();
      resetForm();
      titleInput.focus();
    } else if (key.name === "e") {
      const track = selectedTrack();
      if (track !== null) {
        key.preventDefault();
        controller.dismissMessages();
        editing = track;
        form.title = "Edit track";
        titleInput.value = track.title;
        artistInput.value = track.artist;
        titleInput.focus();
        render(controller.snapshot);
      }
    } else if (key.name === "m" && plainKey && focused === list) {
      const track = selectedTrack();
      if (track && !key.repeated && !controller.snapshot.loading && !deleting) {
        key.preventDefault();
        controller.dismissMessages();
        browse.visible = false;
        merge.open(track);
      }
    } else if (key.name === "d" && plainKey && focused === list) {
      const track = selectedTrack();
      if (track !== null && !key.repeated && !deleting && !controller.snapshot.loading) {
        key.preventDefault();
        pendingDelete = track;
        render(controller.snapshot);
      }
    } else if (key.name === "pageup" || key.name === "pagedown") {
      key.preventDefault();
      void controller.movePage(key.name === "pageup" ? -1 : 1);
    } else if (key.name === "f") {
      const track = selectedTrack();
      if (track !== null) {
        key.preventDefault();
        void controller.toggleFavorite(track);
      }
    } else if (plainKey && focused === list && options.history !== undefined && key.name === "l") {
      key.preventDefault();
      const track = selectedTrack();
      if (track !== null && !key.repeated && !recording && !controller.snapshot.loading) {
        recording = true;
        void controller.recordListen(options.history.api, track.id).finally(() => { recording = false; });
      }
    } else if (plainKey && focused === list && options.history !== undefined && key.name === "h") {
      key.preventDefault();
      if (!recording && !key.repeated) options.history.open();
    } else if (key.name === "/") {
      key.preventDefault();
      searchInput.focus();
    } else if (key.name === "r") {
      key.preventDefault();
      void controller.refresh();
    } else if (key.name === "q" || key.name === "escape") {
      key.preventDefault();
      if (key.name === "escape" && options.onBack !== undefined) options.onBack();
      else options.onQuit?.();
    }
  };
  renderer.keyInput.on("keypress", onKeypress);

  renderer.on("resize", merge.resize);
  render(controller.snapshot);
  const unsubscribe = controller.subscribe(() => render(controller.snapshot));
  list.focus();

  return {
    root,
    show() {
      root.visible = true;
      list.focus();
    },
    hide() {
      merge.hide();
      browse.visible = true;
      root.visible = false;
    },
    destroy() {
      merge.hide();
      renderer.off("resize", merge.resize);
      unsubscribe();
      renderer.keyInput.off("keypress", onKeypress);
      root.destroyRecursively();
    },
  };
}
