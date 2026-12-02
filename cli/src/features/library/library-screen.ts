import {
  BoxRenderable,
  InputRenderable,
  InputRenderableEvents,
  SelectRenderable,
  TextRenderable,
  type CliRenderer,
  type KeyEvent,
  type Renderable,
} from "@opentui/core";
import { LocalApiProblem } from "../../api/client";
import type { Track } from "../../api/tracks";
import type { LibraryController, LibrarySnapshot } from "./library-state";

export interface LibraryScreenOptions {
  readonly onQuit?: () => void;
}

export interface LibraryScreen {
  readonly root: BoxRenderable;
  destroy(): void;
}

const COLOR_HEADING = "#7ad0ff";
const COLOR_HELP = "#8a8a8a";
const COLOR_NOTICE = "#8be28b";
const COLOR_PROBLEM = "#ff7a7a";
const COLOR_BORDER = "#5f5fd7";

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
 *   a: add  e: edit  d: delete  f: favorite  /: search  r: refresh  q: quit
 *
 * OpenTUI core leaves focus traversal to the application, so Tab and Shift+Tab cycle
 * through list, search, title and artist here. From the list, `a` opens the add form,
 * `e` edits the selected track, `f` toggles its favorite state, `d` asks for a second
 * press before deleting, and `/` focuses the search box. Inside the form, Enter moves
 * from title to artist and submits from artist; Escape cancels back to the list.
 * `r` reloads and `q` quits from the list.
 */
export function createLibraryScreen(
  renderer: CliRenderer,
  controller: LibraryController,
  options: LibraryScreenOptions = {},
): LibraryScreen {
  const heading = new TextRenderable(renderer, { id: "library-heading", content: "Library", fg: COLOR_HEADING });
  const searchInput = new InputRenderable(renderer, { id: "track-search", placeholder: "Search title or artist", maxLength: 200 });
  const list = new SelectRenderable(renderer, {
    id: "track-list",
    flexGrow: 1,
    minHeight: 3,
    options: [],
    showDescription: true,
    showSelectionIndicator: true,
  });
  const titleInput = new InputRenderable(renderer, { id: "track-title", placeholder: "Title", maxLength: 200 });
  const artistInput = new InputRenderable(renderer, { id: "track-artist", placeholder: "Artist", maxLength: 200 });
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
    content: "a: add  e: edit  d: delete  f: favorite  /: search  r: refresh  q: quit",
    fg: COLOR_HELP,
  });

  const root = new BoxRenderable(renderer, {
    id: "library-screen",
    flexDirection: "column",
    width: "100%",
    height: "100%",
    padding: 1,
  });
  root.add(heading);
  root.add(searchInput);
  root.add(list);
  root.add(form);
  root.add(status);
  root.add(help);

  /** The track whose deletion is waiting for a second `d`, or null. */
  let pendingDelete: Track | null = null;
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

    // Keep the cursor on the same track across reloads when it is still in the page.
    const previous = selectedTrack();
    const previousIndex = list.getSelectedIndex();
    list.options = snapshot.tracks.map((track) => ({
      name: `${track.favorite ? "♥ " : ""}${track.title}`,
      description: track.artist,
      value: track,
    }));
    const keptIndex = previous === null ? -1 : snapshot.tracks.findIndex((track) => track.id === previous.id);
    list.setSelectedIndex(keptIndex >= 0 ? keptIndex : Math.min(previousIndex, Math.max(snapshot.tracks.length - 1, 0)));

    if (snapshot.loading) {
      status.content = "Loading the library...";
      status.fg = COLOR_HELP;
    } else if (snapshot.problem !== null) {
      status.content = snapshot.problem;
      status.fg = COLOR_PROBLEM;
    } else if (pendingDelete !== null) {
      status.content = `Press d again to delete "${pendingDelete.title}", or any other key to cancel.`;
      status.fg = COLOR_PROBLEM;
    } else if (snapshot.notice !== null) {
      status.content = snapshot.notice;
      status.fg = COLOR_NOTICE;
    } else {
      status.content = "";
    }
    renderer.requestRender();
  }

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
    const focused = renderer.currentFocusedRenderable;
    const typing = focused === titleInput || focused === artistInput;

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

    // Any list key other than a confirming `d` cancels a pending deletion.
    const confirmingDelete = pendingDelete !== null && key.name === "d";
    if (pendingDelete !== null && !confirmingDelete) {
      pendingDelete = null;
      render(controller.snapshot);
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
    } else if (key.name === "d") {
      const track = selectedTrack();
      if (track !== null) {
        key.preventDefault();
        if (confirmingDelete && pendingDelete?.id === track.id) {
          pendingDelete = null;
          void controller.deleteTrack(track.id);
        } else {
          pendingDelete = track;
          render(controller.snapshot);
        }
      }
    } else if (key.name === "f") {
      const track = selectedTrack();
      if (track !== null) {
        key.preventDefault();
        void controller.toggleFavorite(track);
      }
    } else if (key.name === "/") {
      key.preventDefault();
      searchInput.focus();
    } else if (key.name === "r") {
      key.preventDefault();
      void controller.refresh();
    } else if (key.name === "q" || key.name === "escape") {
      key.preventDefault();
      options.onQuit?.();
    }
  };
  renderer.keyInput.on("keypress", onKeypress);

  render(controller.snapshot);
  const unsubscribe = controller.subscribe(() => render(controller.snapshot));
  list.focus();

  return {
    root,
    destroy() {
      unsubscribe();
      renderer.keyInput.off("keypress", onKeypress);
      root.destroyRecursively();
    },
  };
}