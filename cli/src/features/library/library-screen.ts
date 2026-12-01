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
 *   ▶ River Bend
 *     The Lanterns
 *     Midnight Walk
 *     North Harbor
 *   ┌ Add a track ────────────────┐
 *   │ Title  [__________]         │
 *   │ Artist [__________]         │
 *   └─────────────────────────────┘
 *   Added "River Bend" by The Lanterns.
 *   a: add  up/down: move  Tab: switch field  r: refresh  q: quit
 *
 * OpenTUI core leaves focus traversal to the application, so Tab and Shift+Tab cycle
 * through list, title and artist here. `a` opens the form; inside it, Enter moves from
 * title to artist and submits from artist. Escape returns to the list when the terminal
 * delivers it as a key. `r` reloads and `q` quits from the list.
 */
export function createLibraryScreen(
  renderer: CliRenderer,
  controller: LibraryController,
  options: LibraryScreenOptions = {},
): LibraryScreen {
  const heading = new TextRenderable(renderer, { id: "library-heading", content: "Library", fg: COLOR_HEADING });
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
    content: "a: add  up/down: move  Tab: switch field  r: refresh  q: quit",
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
  root.add(list);
  root.add(form);
  root.add(status);
  root.add(help);

  function render(snapshot: LibrarySnapshot): void {
    if (root.isDestroyed || renderer.isDestroyed) return;
    heading.content = snapshot.total === 0 ? "Library - no tracks yet" : `Library - ${snapshot.total} track${snapshot.total === 1 ? "" : "s"}`;
    list.options = snapshot.tracks.map((track) => ({ name: track.title, description: track.artist, value: track }));
    if (snapshot.loading) {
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

  let submitting = false;
  async function submit(): Promise<void> {
    if (submitting) return;
    submitting = true;
    try {
      const result = await controller.addTrack({ title: titleInput.value, artist: artistInput.value });
      if (root.isDestroyed || renderer.isDestroyed) return;
      if (result.ok) {
        titleInput.value = "";
        artistInput.value = "";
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

  /** Tab order: list, title, artist. Wraps around in both directions. */
  const focusOrder: Renderable[] = [list, titleInput, artistInput];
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
        list.focus();
      }
      return;
    }
    if (key.name === "a") {
      key.preventDefault();
      controller.dismissMessages();
      titleInput.focus();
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
