import { expect, test } from "bun:test";
import { RGBA } from "@opentui/core";
import { createTestRenderer, type TestRendererSetup } from "@opentui/core/testing";
import { LocalApiProblem, LocalServiceUnavailableError } from "../src/api/client";
import type { Playlist, PlaylistsApi } from "../src/api/playlists";
import type { ProviderPlaylistsApi } from "../src/api/provider-playlists";
import type { MusicPlatform, ProviderSession, ProviderSignInApi } from "../src/api/provider-sign-in";
import type { TracksApi } from "../src/api/tracks";
import { mountLibraryApp } from "../src/tui/app";
import { fitCells } from "../src/tui/cells";
import { palette } from "../src/tui/theme";

const title = "戴上耳机以后才听见城市另一端传来的雨声与远处车站缓缓驶出的末班列车";
const library: TracksApi = {
  listTracks: async () => ({ items: [], offset: 0, limit: 50, total: 0 }),
  getTrack: async () => { throw new Error("Unexpected GET"); },
  createTrack: async () => { throw new Error("Unexpected POST"); },
  updateTrack: async () => { throw new Error("Unexpected PUT"); },
  setFavorite: async () => { throw new Error("Unexpected favorite"); },
  previewMerge: async () => { throw new Error("Unexpected preview"); },
  confirmMerge: async () => { throw new Error("Unexpected merge"); },
  deleteTrack: async () => { throw new Error("Unexpected DELETE"); },
};
const history = {
  listEvents: async () => ({ items: [], offset: 0, limit: 50, total: 0 }),
  recordListen: async () => { throw new Error("Unexpected listen"); },
};
const track = { id: "one", title, artist: "林间电台", favorite: false, createdAt: "2026-12-02T00:00:00Z" };

function localPlaylists(initial: readonly Playlist[] = []) {
  const items = [...initial];
  const api: PlaylistsApi = {
    list: async () => ({ items: [...items] }),
    entries: async () => ({ items: [
      { id: "first", track },
      { id: "second", track: { ...track, id: "two", title: "Glass Orchard" } },
      { id: "third", track: { ...track, id: "two", title: "Glass Orchard" } },
    ] }),
    create: async (name) => {
      const value = { id: "created", name };
      items.push(value);
      return value;
    },
    rename: async () => { throw new Error("Unexpected rename"); },
    delete: async () => { throw new Error("Unexpected delete"); },
    append: async () => { throw new Error("Unexpected append"); },
    remove: async () => { throw new Error("Unexpected remove"); },
  };
  return { api, items };
}

test("reads an account playlist in order, shows a partial warning, and restores the same selection", async () => {
  await using setup = await createTestRenderer({ width: 60, height: 20 });
  const { api, items } = localPlaylists();
  const playlistId = "source:/music?part#2";
  const calls: [string, string][] = [];
  const pending = Promise.withResolvers<{ previewId: string; entries: [] }>();
  let previewSignal: AbortSignal | undefined;
  const first = { id: "north", title: "Northern Window", artists: ["Juniper"], album: null, durationMs: null };
  const second = { ...first, id: "twilight", title: "Twilight" };
  const last = { ...first, id: "rain", title: "Soft Rain" };
  const providerSignIn: ProviderSignInApi = {
    start: async (platform) => ({ id: "account", platform, status: "authorized" }),
    poll: async () => { throw new Error("Unexpected poll"); },
    cancel: async () => {},
    clearSavedCredential: async () => { throw new Error("Unexpected clear"); },
  };
  const providerPlaylists: ProviderPlaylistsApi = {
    commit: async () => { throw new Error("Unexpected commit"); },
    preview: async (_, items, signal) => {
      expect(items.map((item) => item.id)).toEqual(["north", "twilight", "north", "rain"]);
      previewSignal = signal;
      return pending.promise;
    },
    list: async (id) => {
      expect(id).toBe("account");
      return { items: [
        { id: "one", name: "Dry Leaves", trackCount: null },
        { id: playlistId, name: "Night Train", trackCount: 4 },
      ] };
    },
    tracks: async (id, playlist) => {
      calls.push([id, playlist]);
      return calls.length === 1
        ? { items: [first, second, first], total: 4, complete: false, warning: {
          code: "page-unavailable", message: "The next page could not be loaded. Retry the platform read to check for the remaining tracks.",
        } }
        : { items: [first, second, first, last], total: 4, complete: true, warning: null };
    },
  };
  const app = mountLibraryApp(setup.renderer, library, { playlists: api, providerSignIn, providerPlaylists, reduceMotion: true });
  try {
    setup.mockInput.pressKey("4");
    await setup.waitForFrame((frame) => frame.includes("Choose a music platform"));
    setup.mockInput.pressEnter();
    await setup.waitForFrame((frame) => frame.includes("> Dry Leaves") && frame.includes("Night Train"));
    await setup.mockInput.pressArrow("down");
    setup.mockInput.pressEnter();
    const partial = await setup.waitForFrame((frame) => frame.includes("Incomplete playlist") && frame.includes("3. Northern Window"));
    expect(partial).toContain("3 of 4 playlist entries");
    expect(partial).toContain("The next page could not be loaded.");
    expect(partial).toContain("Enter Retry  p Preview import");
    expect(partial).not.toContain("4. Soft Rain");
    const positions = ["1. Northern Window", "2. Twilight", "3. Northern Window"].map((value) => partial.indexOf(value));
    expect(positions.every((position) => position >= 0)).toBe(true);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
    setup.mockInput.pressEnter();
    const complete = await setup.waitForFrame((frame) => frame.includes("4. Soft Rain"));
    expect(complete).not.toContain("Incomplete playlist");
    expect(calls).toEqual([["account", playlistId], ["account", playlistId]]);
    expect(items).toHaveLength(0);
    setup.mockInput.pressEnter();
    await setup.waitForFrame((frame) => frame.includes("Comparing with your library"));
    await setup.mockInput.pressEscape();
    await Bun.sleep(100); // Allow the terminal's bare-Esc timeout to expire.
    await setup.waitForFrame((frame) => frame.includes("4. Soft Rain"));
    expect(previewSignal?.aborted).toBe(true);
    pending.resolve({ previewId: "preview", entries: [] });
    await setup.flush();
    expect(setup.captureCharFrame()).toContain("Enter Preview import");
    await setup.mockInput.pressEscape();
    await Bun.sleep(100); // A bare Esc is delivered after the escape-sequence timeout.
    await setup.waitForFrame((frame) => frame.includes("> Night Train") && frame.includes("2 of 2 playlists"));
  } finally {
    app.destroy();
  }
});

test("shows the available recovery key for an ended session, a missing playlist and an unavailable preview", async () => {
  await using setup = await createTestRenderer({ width: 60, height: 18 });
  let signIns = 0;
  let previews = 0;
  const app = mountLibraryApp(setup.renderer, library, {
    playlists: localPlaylists().api, reduceMotion: true,
    providerSignIn: {
      start: async (platform) => ({ id: String(++signIns), platform, status: "authorized" }),
      cancel: async () => {}, clearSavedCredential: async () => {},
      poll: async () => { throw new Error("Unexpected poll"); },
    },
    providerPlaylists: {
      list: async (id) => {
        if (id === "1") throw new LocalApiProblem("urn:robin:problem:provider-sign-in-required", "", 409, "Sign in again.");
        return { items: [{ id: "old", name: "Old playlist", trackCount: null }, { id: "new", name: "New playlist", trackCount: 0 }] };
      },
      tracks: async (_, id) => {
        if (id === "old") throw new LocalApiProblem("urn:robin:problem:playlist-not-found", "", 404, "Playlist unavailable.");
        return { complete: true, items: [], total: 0, warning: null };
      },
      preview: async () => {
        if (++previews === 1) throw new LocalServiceUnavailableError("The local service could not be reached.");
        return { previewId: "preview", entries: [] };
      },
      commit: async () => { throw new Error("Unexpected commit"); },
    },
  });
  const shows = (...parts: string[]) => setup.waitForFrame((frame) => parts.every((part) => frame.includes(part)));
  const keys = setup.mockInput;
  try {
    keys.pressKey("4");
    await shows("Enter Sign in");
    keys.pressEnter();
    await shows("The platform session ended.", "Enter Sign in");
    keys.pressEnter();
    await shows("> Old playlist");
    keys.pressEnter();
    await shows("Playlist unavailable.", "Esc Back to playlists");
    await keys.pressEscape();
    await Bun.sleep(100); // Wait for the bare-Esc input timeout.
    await shows("> Old playlist");
    await keys.pressArrow("down");
    keys.pressEnter();
    await shows("0 playlist entries", "Enter Preview import");
    keys.pressEnter();
    await shows("The local service could not be reached.", "Enter Retry");
    keys.pressEnter();
    await shows("Import preview", "Empty playlist.", "i Confirm import");
    expect(signIns).toBe(2);
    expect(previews).toBe(2);
  } finally {
    app.destroy();
  }
});

test("leaving Transfer cancels an account read and discards a late result", async () => {
  await using setup = await createTestRenderer({ width: 80, height: 24 });
  const { api } = localPlaylists();
  const stale = Promise.withResolvers<{ items: { id: string; name: string; trackCount: number }[] }>();
  const cancelled: string[] = [];
  let signIns = 0;
  let firstRead: AbortSignal | undefined;
  const providerSignIn: ProviderSignInApi = {
    start: async (platform) => ({ id: "account-" + ++signIns, platform, status: "authorized" }),
    poll: async () => { throw new Error("Unexpected poll"); },
    cancel: async (id) => { cancelled.push(id); },
    clearSavedCredential: async () => { throw new Error("Unexpected clear"); },
  };
  const providerPlaylists: ProviderPlaylistsApi = {
    commit: async () => { throw new Error("Unexpected commit"); },
    preview: async () => { throw new Error("Unexpected preview"); },
    list: async (id, signal) => {
      if (id === "account-1") {
        firstRead = signal;
        return stale.promise;
      }
      return { items: [{ id: "new", name: "Fresh playlist", trackCount: 0 }] };
    },
    tracks: async () => { throw new Error("Unexpected track read"); },
  };
  const app = mountLibraryApp(setup.renderer, library, { playlists: api, providerSignIn, providerPlaylists, reduceMotion: true });
  try {
    setup.mockInput.pressKey("4");
    await setup.waitForFrame((frame) => frame.includes("Choose a music platform"));
    setup.mockInput.pressEnter();
    await setup.waitForFrame((frame) => frame.includes("Loading account playlists"));
    expect(firstRead?.aborted).toBe(false);
    setup.mockInput.pressKey("1");
    await setup.waitForFrame((frame) => frame.includes("No local playlists yet."));
    expect(firstRead?.aborted).toBe(true);
    expect(cancelled).toEqual(["account-1"]);
    setup.mockInput.pressKey("4");
    await setup.waitForFrame((frame) => frame.includes("Choose a music platform"));
    setup.mockInput.pressEnter();
    await setup.waitForFrame((frame) => frame.includes("> Fresh playlist"));
    stale.resolve({ items: [{ id: "old", name: "Stale playlist", trackCount: 1 }] });
    await Bun.sleep(0);
    await setup.renderOnce();
    expect(setup.captureCharFrame()).toContain("> Fresh playlist");
    expect(setup.captureCharFrame()).not.toContain("Stale playlist");
  } finally {
    app.destroy();
  }
});

test("scans inside Transfer, keeps one challenge across resizes, and retries after expiry", async () => {
  await using setup = await createTestRenderer({ width: 80, height: 24 });
  const { api } = localPlaylists();
  const nextStatus = Promise.withResolvers<ProviderSession>();
  const expiredStatus = Promise.withResolvers<ProviderSession>();
  const scanPoll = Promise.withResolvers<void>();
  const confirmationPoll = Promise.withResolvers<void>();
  let polls = 0;
  const starts: MusicPlatform[] = [];
  const cancelled: string[] = [];
  const qr = { content: "https://example.test/robin/qr", expiresAt: new Date(Date.now() + 60_000).toISOString() };
  const platform: MusicPlatform = "qq-music";
  const first = { id: "first", platform, qr, pollAfterMs: 10, status: "waiting-for-scan" } as const;
  const providerSignIn: ProviderSignInApi = {
    async start(key) {
      starts.push(key);
      return starts.length === 1 ? first : { ...first, id: "retry", pollAfterMs: 60_000 };
    },
    poll: async () => {
      if (++polls === 1) {
        scanPoll.resolve();
        return nextStatus.promise;
      }
      confirmationPoll.resolve();
      return expiredStatus.promise;
    },
    cancel: async (id) => { cancelled.push(id); },
    clearSavedCredential: async () => { throw new Error("Unexpected clear"); },
  };
  const app = mountLibraryApp(setup.renderer, library, { history, playlists: api, providerSignIn, reduceMotion: true });
  try {
    setup.mockInput.pressKey("4");
    await setup.waitForFrame((frame) => frame.includes("Choose a music platform"));
    await setup.mockInput.pressArrow("down");
    setup.mockInput.pressEnter();
    const wide = await setup.waitForFrame((frame) => frame.includes("Waiting for scan") && frame.includes("▀"));
    expect(wide).toContain("Scan with the QQ Music app.");
    expect(starts).toEqual([platform]);
    setup.resize(60, 20);
    const tooShort = await setup.waitForFrame((frame) => frame.includes("Code needs") && frame.includes("Back (Esc)"));
    expect(tooShort).not.toContain("▀");
    setup.resize(60, 26);
    await setup.waitForFrame((frame) => frame.includes("Scan with the QQ Music app.") && frame.includes("▀"));
    expect(starts).toEqual([platform]);
    await scanPoll.promise;
    nextStatus.resolve({ ...first, status: "waiting-for-confirmation" });
    await setup.waitForFrame((frame) => frame.includes("Confirm in the provider app.") && frame.includes("▀"));
    await confirmationPoll.promise;
    expiredStatus.resolve({ id: first.id, platform, status: "expired" });
    await setup.waitForFrame((frame) => frame.includes("Code expired") && frame.includes("Enter Retry"));
    setup.mockInput.pressEnter();
    await setup.waitForFrame((frame) => frame.includes("Waiting for scan") && frame.includes("▀"));
    expect(starts).toEqual([platform, platform]);
    setup.mockInput.pressKey("1");
    await setup.waitForFrame((frame) => frame.includes("No local playlists yet."));
    await setup.waitFor(() => cancelled.includes("retry"));
    expect(cancelled).toEqual(["first", "retry"]);
    setup.mockInput.pressKey("4");
    await setup.waitForFrame((frame) => frame.includes("> QQ Music"));
  } finally {
    app.destroy();
  }
});

test("restores saved sign-in and only clears the chosen platform after confirmation", async () => {
  await using setup = await createTestRenderer({ width: 80, height: 24 });
  const { api } = localPlaylists();
  const cleared: MusicPlatform[] = [];
  const providerSignIn: ProviderSignInApi = {
    start: async (platform) => ({ id: "restored", platform, status: "authorized" }),
    poll: async () => { throw new Error("No QR poll needed"); },
    cancel: async () => {},
    clearSavedCredential: async (platform) => { cleared.push(platform); },
  };
  const app = mountLibraryApp(setup.renderer, library, { history, playlists: api, providerSignIn, reduceMotion: true });
  try {
    setup.mockInput.pressKey("4");
    await setup.waitForFrame((frame) => frame.includes("> NetEase Cloud Music"));
    setup.mockInput.pressEnter();
    const restored = await setup.waitForFrame((frame) => frame.includes("Signed in."));
    expect(restored).not.toContain("▀");
    setup.mockInput.pressEnter();
    await setup.waitForFrame((frame) => frame.includes("> Cancel"));
    setup.mockInput.pressEnter();
    await setup.waitForFrame((frame) => frame.includes("Signed in."));
    expect(cleared).toEqual([]);
    setup.mockInput.pressEnter();
    await setup.mockInput.pressArrow("right");
    setup.mockInput.pressEnter();
    await setup.waitForFrame((frame) => frame.includes("Saved sign-in cleared for NetEase Cloud Music."));
    expect(cleared).toEqual(["netease"]);
  } finally {
    app.destroy();
  }
});

async function waitForMotionFrame(setup: TestRendererSetup, matches: (frame: string) => boolean) {
  const deadline = performance.now() + 1200;
  do {
    await Bun.sleep(12);
    await setup.renderOnce();
    if (matches(setup.captureCharFrame())) return;
  } while (performance.now() < deadline);
  throw new Error(`The motion frame did not appear:\n${setup.captureCharFrame()}`);
}

test("onboards through the playlist view and leaves number keys available in the name field", async () => {
  await using setup = await createTestRenderer({ width: 80, height: 24 });
  const { api, items } = localPlaylists();
  const app = mountLibraryApp(setup.renderer, library, { playlists: api, history, reduceMotion: true });
  try {
    const welcome = await setup.waitForFrame((frame) => frame.includes("No local playlists yet."));
    expect(welcome).toContain("Import a playlist");
    expect(welcome).toContain("●");
    setup.mockInput.pressEnter();
    await setup.waitForFrame((frame) => frame.includes("robin netease playlists"));
    setup.mockInput.pressEscape();
    await Bun.sleep(100); // Allow the parser to distinguish a bare Esc from a key sequence.
    await setup.waitForFrame((frame) => frame.includes("No local playlists yet."));
    setup.mockInput.pressKey("n");
    await setup.waitFor(() => setup.renderer.currentFocusedRenderable?.id === "playlist-name");
    await setup.waitForFrame((frame) => frame.includes("Playlist name") && frame.includes("●"));
    await setup.mockInput.typeText("After Rain 4");
    setup.mockInput.pressEnter();
    await setup.waitFor(() => items.length === 1);
    expect(items[0]?.name).toBe("After Rain 4");
    const created = await setup.waitForFrame((frame) => frame.includes("After Rain 4") && frame.includes("Playlist created."));
    expect(created).not.toContain("●");
    // Fast consecutive navigation routes to the final view.
    await setup.mockInput.pressKeys(["2", "4", "3"]);
    await setup.waitForFrame((frame) => frame.includes("Listening history") && frame.includes("No listens recorded"));
  } finally {
    app.destroy();
  }
});

test("keeps ordered duplicate entries, resizes to one pane, and restores the playlist selection", async () => {
  await using setup = await createTestRenderer({ width: 108, height: 28 });
  const { api } = localPlaylists([{ id: "morning", name: "雨夜手记" }, { id: "night", name: "Night Train" }]);
  const app = mountLibraryApp(setup.renderer, library, { playlists: api, history, reduceMotion: true });
  try {
    const wide = await setup.waitForFrame((frame) => frame.includes("3 playlist entries") && frame.includes("Glass Orchard"));
    expect(wide).toContain("Local playlists");
    expect(wide.match(/Glass Orchard/g)).toHaveLength(2);
    expect(wide).toContain("Artist");
    setup.mockInput.pressEnter();
    await setup.waitFor(() => setup.renderer.currentFocusedRenderable?.id === "playlist-entries");
    setup.resize(60, 20);
    const narrow = await setup.waitForFrame((frame) => frame.includes("Robin / Playlists") && frame.includes("Glass Orchard"));
    expect(narrow).toContain("…");
    expect(narrow).not.toContain("Local playlists");
    expect(narrow).not.toContain("Tab Switch pane");
    setup.mockInput.pressTab();
    await setup.flush();
    expect(setup.renderer.currentFocusedRenderable?.id).toBe("playlist-entries");
    setup.mockInput.pressEnter();
    await setup.waitForFrame((frame) => frame.includes("末班列车"));
    await setup.mockInput.pressKey("n");
    await setup.flush();
    const details = setup.captureCharFrame();
    expect(details).toContain("末班列车");
    expect(details).not.toContain("New playlist");
    setup.mockInput.pressEscape();
    await Bun.sleep(100); // Allow the parser to distinguish a bare Esc from a key sequence.
    await setup.waitForFrame((frame) => frame.includes("Glass Orchard"));
    expect(setup.renderer.currentFocusedRenderable?.id).toBe("playlist-entries");
    setup.mockInput.pressEscape();
    await Bun.sleep(100); // Allow the parser to distinguish a bare Esc from a key sequence.
    await setup.waitForFrame((frame) => frame.includes("Local playlists"));
    expect(setup.renderer.currentFocusedRenderable?.id).toBe("playlist-list");
  } finally {
    app.destroy();
  }
});

test("ends the exit animation after one request and supports a static mode", async () => {
  for (const reduceMotion of [false, true]) {
    await using setup = await createTestRenderer({ width: 80, height: 24 });
    const { api } = localPlaylists();
    const quit = Promise.withResolvers<void>();
    let count = 0;
    const app = mountLibraryApp(setup.renderer, library, {
      playlists: api, reduceMotion, onQuit: () => { count++; quit.resolve(); },
    });
    try {
      const welcome = await setup.waitForFrame((frame) => frame.includes("No local playlists yet."));
      const started = performance.now();
      await setup.mockInput.pressKeys(["q", "q"]);
      if (!reduceMotion) {
        const flight = await setup.waitForFrame((frame) => !frame.includes("No local playlists yet.") && frame.includes("●"));
        const footer = (frame: string) => frame.split("\n").findIndex((line) => line.includes("1-4 Choose view"));
        expect(footer(flight)).toBe(footer(welcome));
      }
      await quit.promise;
      expect(count).toBe(1);
      if (!reduceMotion) expect(performance.now() - started).toBeGreaterThanOrEqual(550);
    } finally {
      app.destroy();
    }
  }
});

test("blinks while waiting and restores the eye when the playlist result arrives", async () => {
  await using setup = await createTestRenderer({ width: 80, height: 24 });
  const { api } = localPlaylists();
  const pending = Promise.withResolvers<Awaited<ReturnType<PlaylistsApi["list"]>>>();
  const app = mountLibraryApp(setup.renderer, library, { playlists: { ...api, list: () => pending.promise } });
  try {
    const waiting = await setup.waitForFrame((frame) => frame.includes("Loading playlists...") && frame.includes("●"));
    await waitForMotionFrame(setup, (frame) => frame === waiting.replace("●", "━"));
    pending.resolve({ items: [] });
    const loaded = await setup.waitForFrame((frame) => frame.includes("No local playlists yet.") && frame.includes("●"));
    expect(loaded).not.toContain("Loading playlists...");
  } finally {
    app.destroy();
  }
});

test("confirms a saved playlist before nodding and interrupts the nod on navigation", async () => {
  await using setup = await createTestRenderer({ width: 80, height: 24 });
  const { api } = localPlaylists();
  const saved = Promise.withResolvers<Playlist>();
  const refreshed = Promise.withResolvers<{ items: readonly Playlist[] }>();
  let requested = false;
  const app = mountLibraryApp(setup.renderer, library, {
    history,
    playlists: {
      ...api,
      list: () => requested ? refreshed.promise : api.list(),
      create: () => { requested = true; return saved.promise; },
    },
  });
  try {
    await setup.waitForFrame((frame) => frame.includes("No local playlists yet."));
    setup.mockInput.pressKey("n");
    await setup.waitFor(() => setup.renderer.currentFocusedRenderable?.id === "playlist-name");
    await setup.mockInput.typeText("After Rain");
    setup.mockInput.pressEnter();
    await setup.waitFor(() => requested);
    expect(setup.captureCharFrame()).not.toContain("Playlist created.");
    saved.resolve({ id: "rain", name: "After Rain" });
    await waitForMotionFrame(setup, (frame) => frame.includes("Playlist created.") && frame.includes("After Rain") && frame.includes("⠠⣀⣤⠞"));
    await setup.mockInput.pressKeys(["2", "4", "3"]);
    const view = await setup.waitForFrame((frame) => frame.includes("[3 History]") && frame.includes("Listening history"));
    const target = view.indexOf("[3 History]");
    const accent = RGBA.fromHex(palette.accent);
    await waitForMotionFrame(setup, () => {
      const rule = setup.captureSpans().lines[1]?.spans ?? [];
      const marker = rule.findIndex((span) => span.fg.equals(accent));
      return rule[marker]?.width === 6 && rule.slice(0, marker).reduce((total, span) => total + span.width, 0) === target;
    });
    expect(setup.captureCharFrame()).not.toContain("⠠⣀⣤⠞");
  } finally {
    app.destroy();
  }
});

test("cell-width truncation preserves a full Chinese glyph or combined letter", () => {
  expect(fitCells("曲庫收藏", 5)).toBe("曲庫…");
  expect(fitCells("e\u0301cho", 2)).toBe("e\u0301…");
});
