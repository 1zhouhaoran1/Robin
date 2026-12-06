import {
  BoxRenderable, InputRenderable, StyledText, TextRenderable, Timeline, createCliRenderer, fg, getTimelineEngine,
  type CliRenderer, type KeyEvent,
} from "@opentui/core";
import type { ListeningHistoryApi } from "../api/listening-history";
import type { PlaylistsApi } from "../api/playlists";
import type { ProviderPlaylistsApi } from "../api/provider-playlists";
import type { ProviderSignInApi } from "../api/provider-sign-in";
import type { TracksApi } from "../api/tracks";
import { createLibraryScreen, type LibraryScreen } from "../features/library/library-screen";
import { LibraryController } from "../features/library/library-state";
import { createHistoryScreen } from "../features/listening-history/history-screen";
import { createPlaylistScreen } from "../features/playlists/playlist-screen";
import { createPlatformSignInScreen } from "../features/platform-sign-in/platform-sign-in-screen";
import { canShowRobin, createRobinBird } from "./components/robin-bird";
import { fitCells } from "./cells";
import { palette } from "./theme";

export interface LibraryApp {
  readonly controller: LibraryController;
  readonly screen: LibraryScreen;
  destroy(): void;
}

type Destination = "Playlists" | "Library" | "History" | "Transfer";
type Screen = { readonly root: BoxRenderable; show(): void; destroy(): void };
type AppOptions = {
  readonly onQuit?: () => void;
  readonly history?: ListeningHistoryApi;
  readonly playlists?: PlaylistsApi;
  readonly providerSignIn?: ProviderSignInApi;
  readonly providerPlaylists?: ProviderPlaylistsApi;
  readonly reduceMotion?: boolean;
};
const navigation: readonly Destination[] = ["Playlists", "Library", "History", "Transfer"];
const tabGap = " ";
const tabWidths = navigation.map((tab) => tab.length + 4);
const tabsWidth = tabWidths.reduce((total, width) => total + width, navigation.length - 1);
const markerWidth = 6;
const markerPositions = tabWidths.map((_, index) => tabWidths.slice(0, index)
  .reduce((column, width) => column + width + tabGap.length, 0));

/** Mounts the interactive app. Without the playlist API, opens the library directly. */
export function mountLibraryApp(renderer: CliRenderer, tracks: TracksApi, options: AppOptions = {}): LibraryApp {
  const shared = options.playlists !== undefined;
  const reduced = options.reduceMotion === true || !shared;
  renderer.setBackgroundColor(palette.paper);
  const shell = new BoxRenderable(renderer, {
    id: "robin-shell", width: "100%", height: "100%", flexDirection: "column", backgroundColor: palette.paper,
  });
  const header = new TextRenderable(renderer, {
    id: "robin-header", marginLeft: 1, marginRight: 1, height: 1, wrapMode: "none", visible: shared,
  });
  const border = new TextRenderable(renderer, {
    id: "robin-header-rule", marginLeft: 1, marginRight: 1, height: 1, wrapMode: "none", visible: shared,
  });
  const footerRule = new TextRenderable(renderer, {
    id: "robin-footer-rule", marginLeft: 1, marginRight: 1, height: 1, wrapMode: "none", fg: palette.rule, visible: shared,
  });
  const content = new BoxRenderable(renderer, { id: "robin-content", flexGrow: 1, minHeight: 0 });
  const footer = new TextRenderable(renderer, {
    id: "robin-navigation-help", marginLeft: 1, marginRight: 1, height: 1, wrapMode: "none", fg: palette.muted, visible: shared,
  });
  const bird = createRobinBird(renderer, reduced);
  shell.add(header);
  shell.add(border);
  shell.add(content);
  shell.add(footerRule);
  shell.add(footer);
  shell.add(bird.view);
  renderer.root.add(shell);

  let destination: Destination;
  let current: Screen | undefined;
  let history: ReturnType<typeof createHistoryScreen> | undefined;
  let markerTimeline: Timeline | undefined;
  let marker: { start: number; end: number; rightward: boolean } | undefined;
  let waiting = false;
  let confirming = false;
  let closing = false;
  const controller = new LibraryController(tracks);
  const library = createLibraryScreen(renderer, controller, {
    onQuit: requestQuit,
    onBack: shared ? () => open("Playlists") : undefined,
    history: options.history === undefined ? undefined : { api: options.history, open: () => open("History") },
  });
  library.root.visible = false;
  let libraryOpened = false;
  const playlists = options.playlists === undefined ? undefined : createPlaylistScreen(renderer, options.playlists, tracks, {
    exportFile: options.providerPlaylists && ((playlist) => {
      open("Transfer");
      transfer.exportPlaylist(playlist);
    }),
    goToTransfer: () => open("Transfer"), onQuit: requestQuit, onState: updateBird, onCreated: confirmPlaylist,
  });
  const transfer = createPlatformSignInScreen(renderer, options.providerSignIn, options.providerPlaylists,
    openPlaylist, options.playlists, () => open("Playlists"), (enabled) => { footer.visible = shared && enabled; });

  function openPlaylist(id: string) {
    open("Playlists");
    playlists?.openEntries(id);
  }

  function tabLabels() {
    return navigation.map((item, i) => item === destination ? `[${i + 1} ${item}]` : ` ${i + 1} ${item} `);
  }

  function paintMarker(width = Math.max(1, renderer.width - 2)) {
    if (border.isDestroyed || renderer.isDestroyed) return;
    if (renderer.width < 72 || marker === undefined) {
      border.content = new StyledText([fg(palette.rule)("─".repeat(width))]);
      return;
    }
    const offset = width - tabsWidth;
    const start = offset + Math.max(0, Math.round(marker.start));
    const end = Math.min(width, offset + Math.round(marker.end));
    const trace = Math.max(0, end - start - markerWidth);
    border.content = new StyledText([
      fg(palette.rule)("─".repeat(start)),
      fg(palette.inkTrace)("─".repeat(marker.rightward ? trace : 0)),
      fg(palette.accent)("─".repeat(end - start - trace)),
      fg(palette.inkTrace)("─".repeat(marker.rightward ? 0 : trace)),
      fg(palette.rule)("─".repeat(width - end)),
    ]);
  }

  function paintChrome() {
    if (!shared || renderer.isDestroyed || shell.isDestroyed) return;
    const width = Math.max(1, renderer.width - 2);
    const tabs = tabLabels();
    if (renderer.width >= 72 && width >= tabsWidth + 9) {
      const gap = width - tabsWidth - 5;
      const styled = tabs.flatMap((tab, i) => [
        ...(i === 0 ? [] : [fg(palette.ink)(tabGap)]),
        fg(i === navigation.indexOf(destination) ? palette.accent : palette.ink)(tab),
      ]);
      header.content = new StyledText([fg(palette.ink)("Robin" + " ".repeat(gap)), ...styled]);
    } else {
      header.content = new StyledText([
        fg(palette.ink)(fitCells("Robin / ", width)),
        fg(palette.accent)(width > 8 ? fitCells(destination, width - 8) : ""),
      ]);
    }
    paintMarker(width);
    const keys = destination === "Transfer"
      ? (options.providerSignIn === undefined ? "  Esc Playlists   q Quit" : "   q Quit") : "";
    footerRule.content = "─".repeat(width);
    const labels = renderer.width < 72 ? "1 Playlists  2 Library  3 History  4 Transfer" : "1-4 Choose view";
    footer.content = fitCells(labels + keys, width);
  }

  function settleMarker() {
    if (markerTimeline !== undefined && !renderer.isDestroyed) {
      getTimelineEngine(renderer).unregister(markerTimeline);
    }
    markerTimeline = undefined;
    const start = markerPositions[navigation.indexOf(destination)] ?? 0;
    marker = { start, end: start + markerWidth, rightward: true };
  }

  function moveMarker() {
    const from = marker;
    settleMarker();
    const target = marker;
    if (reduced || renderer.width < 72 || from === undefined || target === undefined
      || (from.start === target.start && from.end === target.end)) return;
    marker = from;
    const rightward = from.start + from.end < target.start + target.end;
    const travel = { progress: 0 };
    const distance = Math.abs(target.start - from.start);
    const duration = 172 + Math.min(46, distance * 1.1);
    const timeline = markerTimeline = new Timeline({
      duration,
      autoplay: false,
      onComplete: () => {
        settleMarker();
        paintMarker();
      },
    });
    timeline.add(travel, {
      progress: 1,
      duration,
      ease: "linear",
      onUpdate: () => {
        const progress = travel.progress ** 2 * (3 - 2 * travel.progress);
        const stretch = Math.min(6, distance / 3) * Math.sin(Math.PI * progress);
        marker = {
          start: from.start + (target.start - from.start) * progress - (rightward ? 0 : stretch),
          end: from.end + (target.end - from.end) * progress + (rightward ? stretch : 0),
          rightward,
        };
        paintMarker();
      },
    });
    getTimelineEngine(renderer).register(timeline);
    timeline.play();
  }

  function updateBird() {
    if (closing || renderer.isDestroyed || shell.isDestroyed) return;
    bird.view.visible = shared && destination === "Playlists" && canShowRobin(renderer.width, renderer.height)
      && (confirming || playlists?.empty === true || playlists?.waiting === true);
    const next = bird.view.visible && playlists?.waiting === true;
    if (next !== waiting) {
      waiting = next;
      bird.setWaiting(waiting);
    }
  }

  function confirmPlaylist() {
    if (reduced || closing || destination !== "Playlists" || !canShowRobin(renderer.width, renderer.height)) return;
    confirming = true;
    playlists?.setConfirmationSpace(true);
    bird.nod();
  }

  function dismissConfirmation() {
    if (!confirming) return;
    confirming = false;
    bird.cancelNod();
    playlists?.setConfirmationSpace(false);
  }

  function open(next: Destination) {
    if (closing || next === destination) return;
    let view: Screen;
    if (next === "Library") view = library;
    else if (next === "Playlists" && playlists !== undefined) view = playlists;
    else if (next === "History" && options.history !== undefined) {
      history ??= createHistoryScreen(renderer, options.history, { onBack: () => open("Library"), onQuit: requestQuit });
      view = history;
    } else if (next === "Transfer" && shared) {
      view = transfer;
    } else return;
    dismissConfirmation();
    if (current !== undefined) {
      if (current === transfer) transfer.hide();
      if (current === library) library.hide();
      if (current === playlists) playlists.hide();
      renderer.currentFocusedRenderable?.blur();
      current.root.visible = false;
      content.remove(current.root);
    }
    current = view;
    destination = next;
    content.add(view.root);
    view.show();
    if (next === "Library" && !libraryOpened) {
      libraryOpened = true;
      void controller.refresh();
    }
    moveMarker();
    paintChrome();
    updateBird();
  }

  function onKeypress(key: KeyEvent) {
    if (!shared || key.defaultPrevented || key.ctrl || key.meta || key.option || key.super || key.hyper) return;
    if (closing) {
      key.preventDefault();
      return;
    }
    dismissConfirmation();
    if (renderer.currentFocusedRenderable instanceof InputRenderable) {
      if (destination === "Transfer" && key.name === "escape" && transfer.key(key.name)) key.preventDefault();
      return;
    }
    if (destination === "Transfer" && transfer.key(key.name)) {
      key.preventDefault();
      return;
    }
    if (destination === "Transfer" && (key.name === "escape" || key.name === "q")) {
      key.preventDefault();
      if (key.name === "escape") open("Playlists");
      else requestQuit();
      return;
    }
    const next = /^[1-4]$/.test(key.name) ? navigation[Number(key.name) - 1] : undefined;
    if (next === undefined) return;
    key.preventDefault();
    open(next);
  }

  function requestQuit() {
    if (closing) return;
    closing = true;
    if (destination === "Transfer") transfer.hide();
    dismissConfirmation();
    settleMarker();
    paintMarker();
    if (reduced || !canShowRobin(renderer.width, renderer.height)) {
      options.onQuit?.();
      return;
    }
    renderer.currentFocusedRenderable?.blur();
    if (current !== undefined) current.root.visible = false;
    void bird.flyAway().finally(() => options.onQuit?.());
  }

  function onResize() {
    if (renderer.width < 72) settleMarker();
    if (!canShowRobin(renderer.width, renderer.height)) dismissConfirmation();
    paintChrome();
    if (destination === "Transfer") transfer.resize();
    updateBird();
  }

  renderer.keyInput.prependListener("keypress", onKeypress);
  renderer.on("resize", onResize);
  open(shared ? "Playlists" : "Library");
  return {
    controller,
    screen: library,
    destroy() {
      settleMarker();
      bird.stop();
      renderer.keyInput.off("keypress", onKeypress);
      renderer.off("resize", onResize);
      history?.destroy();
      library.destroy();
      playlists?.destroy();
      transfer.destroy();
      if (!shell.isDestroyed) shell.destroyRecursively();
    },
  };
}

/** Opens the interactive terminal interface and resolves once the user quits. */
export async function runTui(
  tracks: TracksApi, history: ListeningHistoryApi, playlists: PlaylistsApi, providerSignIn: ProviderSignInApi,
  providerPlaylists: ProviderPlaylistsApi,
): Promise<void> {
  const quit = Promise.withResolvers<void>();
  const renderer = await createCliRenderer({ exitOnCtrlC: true, onDestroy: () => quit.resolve() });
  const app = mountLibraryApp(renderer, tracks, {
    history, playlists, providerSignIn, providerPlaylists, onQuit: quit.resolve, reduceMotion: process.env.ROBIN_REDUCE_MOTION === "1",
  });
  try {
    await quit.promise;
  } finally {
    app.destroy();
    if (!renderer.isDestroyed) renderer.destroy();
  }
}
