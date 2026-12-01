import { createCliRenderer, type CliRenderer } from "@opentui/core";
import type { TracksApi } from "../api/tracks";
import { createLibraryScreen, type LibraryScreen } from "../features/library/library-screen";
import { LibraryController } from "../features/library/library-state";

export interface LibraryApp {
  readonly controller: LibraryController;
  readonly screen: LibraryScreen;
  destroy(): void;
}

/** Mounts the library view on a renderer and loads the first page. Works with the test renderer. */
export function mountLibraryApp(
  renderer: CliRenderer,
  tracks: TracksApi,
  options: { readonly onQuit?: () => void } = {},
): LibraryApp {
  const controller = new LibraryController(tracks);
  const screen = createLibraryScreen(renderer, controller, options);
  renderer.root.add(screen.root);
  void controller.refresh();
  return {
    controller,
    screen,
    destroy() {
      screen.destroy();
      if (screen.root.parent !== null) renderer.root.remove(screen.root);
    },
  };
}

/** Opens the interactive terminal interface and resolves once the user quits. */
export async function runTui(tracks: TracksApi): Promise<void> {
  let quit = (): void => {};
  const quitRequested = new Promise<void>((resolve) => {
    quit = resolve;
  });

  const renderer = await createCliRenderer({ exitOnCtrlC: true, onDestroy: () => quit() });
  const app = mountLibraryApp(renderer, tracks, { onQuit: quit });
  try {
    await quitRequested;
  } finally {
    app.destroy();
    if (!renderer.isDestroyed) renderer.destroy();
  }
}
