import { createCliRenderer, type CliRenderer } from "@opentui/core";
import type { ListeningHistoryApi } from "../api/listening-history";
import type { TracksApi } from "../api/tracks";
import { createLibraryScreen, type LibraryScreen } from "../features/library/library-screen";
import { LibraryController } from "../features/library/library-state";
import { createHistoryScreen } from "../features/listening-history/history-screen";

export interface LibraryApp {
  readonly controller: LibraryController;
  readonly screen: LibraryScreen;
  destroy(): void;
}

/** Mounts the library view on a renderer and loads the first page. Works with the test renderer. */
export function mountLibraryApp(
  renderer: CliRenderer,
  tracks: TracksApi,
  options: { readonly onQuit?: () => void; readonly history?: ListeningHistoryApi } = {},
): LibraryApp {
  const controller = new LibraryController(tracks);
  let historyScreen: ReturnType<typeof createHistoryScreen> | undefined;
  const screen = createLibraryScreen(renderer, controller, {
    onQuit: options.onQuit,
    history: options.history === undefined ? undefined : { api: options.history, open: openHistory },
  });

  function openHistory(): void {
    if (options.history === undefined || historyScreen !== undefined) return;
    screen.root.visible = false;
    historyScreen = createHistoryScreen(renderer, options.history, {
      onBack() {
        historyScreen?.destroy();
        historyScreen = undefined;
        screen.show();
      },
      onQuit: options.onQuit,
    });
    renderer.root.add(historyScreen.root);
  }

  renderer.root.add(screen.root);
  void controller.refresh();
  return {
    controller,
    screen,
    destroy() {
      historyScreen?.destroy();
      screen.destroy();
      if (screen.root.parent !== null) renderer.root.remove(screen.root);
    },
  };
}

/** Opens the interactive terminal interface and resolves once the user quits. */
export async function runTui(tracks: TracksApi, history: ListeningHistoryApi): Promise<void> {
  let quit = (): void => {};
  const quitRequested = new Promise<void>((resolve) => {
    quit = resolve;
  });

  const renderer = await createCliRenderer({ exitOnCtrlC: true, onDestroy: () => quit() });
  const app = mountLibraryApp(renderer, tracks, { history, onQuit: quit });
  try {
    await quitRequested;
  } finally {
    app.destroy();
    if (!renderer.isDestroyed) renderer.destroy();
  }
}
