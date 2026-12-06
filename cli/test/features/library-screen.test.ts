import { afterEach, describe, expect, test } from "bun:test";
import { createTestRenderer, type TestRendererSetup } from "@opentui/core/testing";
import { InputRenderable, SelectRenderable, type Renderable } from "@opentui/core";
import { LocalApiClient } from "../../src/api/client";
import { createTracksApi, type TrackPage } from "../../src/api/tracks";
import { mountLibraryApp } from "../../src/tui/app";
import { MOCK_TOKEN, startMockTracksService, type MockTracksService } from "../support/mock-tracks-service";
import { waitForLibrary } from "../support/wait-for-library";

/**
 * Drives the real OpenTUI screen through the test renderer: keys are pressed, frames are
 * captured as text and requests go to the mock service over real HTTP.
 */

let setup: TestRendererSetup;
let service: MockTracksService;

afterEach(async () => {
  if (setup) await setup.dispose().catch(() => undefined);
  setup = undefined as unknown as TestRendererSetup;
  if (service) service.stop();
  service = undefined as unknown as MockTracksService;
});

async function mountApp() {
  service = startMockTracksService();
  setup = await createTestRenderer({ width: 80, height: 20 });
  let quitCalls = 0;
  const app = mountLibraryApp(
    setup.renderer,
    createTracksApi(new LocalApiClient({ port: service.port, token: MOCK_TOKEN })),
    { onQuit: () => { quitCalls += 1; } },
  );
  await settle(app);
  return { app, quitCalls: () => quitCalls };
}

/** Waits until the controller is idle and the renderer has produced a frame for it. */
async function settle(app: ReturnType<typeof mountLibraryApp>): Promise<void> {
  await waitForLibrary(app.controller);
  await setup.flush();
}

function frame(): string {
  return setup.captureCharFrame();
}

/** Finds a renderable anywhere in the tree; `getRenderable` only looks at direct children. */
function byId(id: string): Renderable {
  const visit = (node: Renderable): Renderable | undefined => {
    if (node.id === id) return node;
    for (const child of node.getChildren()) {
      const found = visit(child);
      if (found) return found;
    }
    return undefined;
  };
  const renderable = visit(setup.renderer.root);
  if (renderable === undefined) throw new Error(`no renderable with id "${id}"`);
  return renderable;
}

function input(id: string): InputRenderable {
  const renderable = byId(id);
  expect(renderable).toBeInstanceOf(InputRenderable);
  return renderable as InputRenderable;
}

/** Keys are parsed asynchronously; wait until the focus change they cause has landed. */
async function focusOn(renderable: Renderable): Promise<void> {
  await setup.waitFor(() => setup.renderer.currentFocusedRenderable === renderable);
}

describe("library screen", () => {
  test("a pending load can finish after the renderer closes", async () => {
    setup = await createTestRenderer({ width: 80, height: 20 });
    const response = Promise.withResolvers<TrackPage>();
    const app = mountLibraryApp(setup.renderer, {
      listTracks: () => response.promise,
      createTrack: async () => { throw new Error("Unexpected createTrack call"); },
      getTrack: async () => { throw new Error("Unexpected getTrack call"); },
      updateTrack: async () => { throw new Error("Unexpected updateTrack call"); },
      deleteTrack: async () => { throw new Error("Unexpected deleteTrack call"); },
      setFavorite: async () => { throw new Error("Unexpected setFavorite call"); },
      previewMerge: async () => { throw new Error("Unexpected preview"); },
      confirmMerge: async () => { throw new Error("Unexpected merge"); },
    });

    await setup.dispose();
    response.resolve({ items: [], total: 0, limit: 50, offset: 0 });
    await Bun.sleep(0);

    expect(app.controller.snapshot.loading).toBe(false);
    app.destroy();
  });

  test("shows the saved tracks newest first with the total", async () => {
    const { app } = await mountApp();
    await app.controller.addTrack({ title: "Midnight Walk", artist: "North Harbor" });
    await app.controller.addTrack({ title: "River Bend", artist: "The Lanterns" });
    await settle(app);

    const text = frame();
    expect(text).toContain("Library - 2 tracks");
    expect(text.indexOf("River Bend")).toBeGreaterThan(-1);
    expect(text.indexOf("River Bend")).toBeLessThan(text.indexOf("Midnight Walk"));
    expect(text).toContain("The Lanterns");
  });

  test("an empty library says so", async () => {
    await mountApp();

    expect(frame()).toContain("Library - no tracks yet");
  });

  test("adding a track from the form calls the API, updates the list and reports success", async () => {
    const { app } = await mountApp();
    const title = input("track-title");
    const artist = input("track-artist");
    const list = byId("track-list");

    await setup.mockInput.pressKey("a");
    expect(setup.renderer.currentFocusedRenderable).toBe(title);

    await setup.mockInput.typeText("Midnight Walk");
    await setup.mockInput.pressEnter();
    expect(setup.renderer.currentFocusedRenderable).toBe(artist);

    await setup.mockInput.typeText("North Harbor");
    await setup.mockInput.pressEnter();
    await setup.waitFor(() => app.controller.snapshot.total === 1 && !app.controller.snapshot.loading);
    await setup.flush();

    const posts = service.requests.filter((request) => request.method === "POST");
    expect(posts).toHaveLength(1);
    expect(JSON.parse(posts[0]?.body ?? "{}")).toEqual({ title: "Midnight Walk", artist: "North Harbor" });

    const text = frame();
    expect(text).toContain("Library - 1 track");
    expect(text).toContain("Midnight Walk");
    expect(text).toContain('Added "Midnight Walk" by North Harbor.');
    expect(title.value).toBe("");
    expect(artist.value).toBe("");
    expect(setup.renderer.currentFocusedRenderable).toBe(list);
  });

  test("a rejected track keeps the typed title, shows the field error and focuses the field", async () => {
    const { app } = await mountApp();
    const title = input("track-title");
    const artist = input("track-artist");

    await setup.mockInput.pressKey("a");
    await setup.mockInput.typeText("Midnight Walk");
    await setup.mockInput.pressEnter();
    await setup.mockInput.pressEnter(); // artist is still empty: the service rejects it
    await setup.waitFor(() => app.controller.snapshot.problem !== null);
    await setup.flush();

    expect(frame()).toContain("artist: Enter a non-blank artist.");
    expect(setup.renderer.currentFocusedRenderable).toBe(artist);
    expect(title.value).toBe("Midnight Walk");
    expect(app.controller.snapshot.total).toBe(0);
  });

  test("Tab cycles through list, search, title and artist and wraps back to the list", async () => {
    const { app, quitCalls } = await mountApp();
    const list = byId("track-list");
    const search = input("track-search");
    const title = input("track-title");
    const artist = input("track-artist");
    expect(setup.renderer.currentFocusedRenderable).toBe(list);

    await setup.mockInput.pressTab();
    expect(setup.renderer.currentFocusedRenderable).toBe(search);
    await setup.mockInput.pressTab();
    expect(setup.renderer.currentFocusedRenderable).toBe(title);
    await setup.mockInput.pressTab();
    expect(setup.renderer.currentFocusedRenderable).toBe(artist);
    await setup.mockInput.pressTab();
    expect(setup.renderer.currentFocusedRenderable).toBe(list);
    await setup.mockInput.pressTab({ shift: true });
    expect(setup.renderer.currentFocusedRenderable).toBe(artist);
    await setup.mockInput.pressTab({ shift: true });
    expect(setup.renderer.currentFocusedRenderable).toBe(title);
    await setup.mockInput.pressTab({ shift: true });
    expect(setup.renderer.currentFocusedRenderable).toBe(search);
    await setup.mockInput.pressTab({ shift: true });
    expect(setup.renderer.currentFocusedRenderable).toBe(list);

    const getsBefore = service.requests.filter((request) => request.method === "GET").length;
    await setup.mockInput.pressKey("r");
    await setup.waitFor(() => service.requests.filter((request) => request.method === "GET").length > getsBefore);

    await setup.mockInput.pressKey("q");
    expect(quitCalls()).toBe(1);
    expect(app.controller.snapshot.total).toBe(0);
  });

  test("a Tab pressed inside the form never inserts a character", async () => {
    await mountApp();

    await setup.mockInput.pressKey("a");
    await setup.mockInput.typeText("ab");
    await setup.mockInput.pressTab();
    await setup.mockInput.typeText("cd");

    expect(input("track-title").value).toBe("ab");
    expect(input("track-artist").value).toBe("cd");
  });

  test("letters typed inside the form never trigger list shortcuts", async () => {
    const { app, quitCalls } = await mountApp();

    await setup.mockInput.pressKey("a");
    await setup.mockInput.typeText("rqra");

    expect(input("track-title").value).toBe("rqra");
    expect(quitCalls()).toBe(0);
    expect(app.controller.snapshot.total).toBe(0);
  });

  test("an unavailable service is reported clearly and r recovers once it answers again", async () => {
    const { app } = await mountApp();
    const port = service.port;
    service.stop();

    await setup.mockInput.pressKey("r");
    await settle(app);
    expect(frame()).toContain("Robin's local service is not responding.");

    service = startMockTracksService(port);
    await setup.mockInput.pressKey("r");
    await settle(app);
    expect(frame()).not.toContain("not responding");
  });

  test("e edits the selected track through the form and reports the save", async () => {
    const { app } = await mountApp();
    await app.controller.addTrack({ title: "Midnight Walk", artist: "North Harbor" });
    await settle(app);
    const title = input("track-title");
    const artist = input("track-artist");

    await setup.mockInput.pressKey("e");
    await focusOn(title);
    expect(title.value).toBe("Midnight Walk");
    expect(artist.value).toBe("North Harbor");
    await setup.flush();
    expect(frame()).toContain("Edit track");

    await setup.mockInput.typeText(" (Remaster)");
    await setup.mockInput.pressEnter();
    await focusOn(artist);
    await setup.mockInput.pressEnter();
    await setup.waitFor(() => app.controller.snapshot.notice !== null && !app.controller.snapshot.loading);
    await setup.flush();

    const puts = service.requests.filter((request) => request.method === "PUT" && !request.path.endsWith("/favorite"));
    expect(puts).toHaveLength(1);
    expect(JSON.parse(puts[0]?.body ?? "{}")).toEqual({ title: "Midnight Walk (Remaster)", artist: "North Harbor" });
    expect(frame()).toContain('Saved "Midnight Walk (Remaster)" by North Harbor.');
    expect(frame()).toContain("Midnight Walk (Remaster)");
    expect(frame()).toContain("Add a track");
    expect(title.value).toBe("");
    expect(setup.renderer.currentFocusedRenderable).toBe(byId("track-list"));
  });

  test("Escape inside the form cancels the edit without a request", async () => {
    const { app } = await mountApp();
    await app.controller.addTrack({ title: "Midnight Walk", artist: "North Harbor" });
    await settle(app);

    await setup.mockInput.pressKey("e");
    await focusOn(input("track-title"));
    await setup.mockInput.typeText(" (Remaster)");
    await setup.mockInput.pressEscape();
    // A bare ESC is delivered after the parser's escape-sequence disambiguation delay.
    await Bun.sleep(100);
    await focusOn(byId("track-list"));
    await setup.flush();

    expect(input("track-title").value).toBe("");
    expect(frame()).toContain("Add a track");
    expect(service.requests.filter((request) => request.method === "PUT")).toHaveLength(0);
    expect(app.controller.snapshot.tracks[0]?.title).toBe("Midnight Walk");
  });

  test("d opens confirmation and only y deletes the selected track", async () => {
    const { app } = await mountApp();
    await app.controller.addTrack({ title: "Midnight Walk", artist: "North Harbor" });
    await settle(app);

    await setup.mockInput.pressKey("d");
    await setup.flush();
    expect(frame()).toContain("y: confirm  Esc: cancel");
    expect(frame()).toContain("Delete from library and all local playlists");
    expect(frame()).toContain('"Midnight Walk"');
    await setup.mockInput.pressKey("d");
    await setup.mockInput.pressKey("\x1b[100;1:2u"); // Kitty reports an automatic repeat of d.
    expect(service.requests.filter((request) => request.method === "DELETE")).toHaveLength(0);

    await setup.mockInput.pressKey("y");
    await setup.waitFor(() => app.controller.snapshot.total === 0 && !app.controller.snapshot.loading);
    await setup.flush();

    expect(service.requests.filter((request) => request.method === "DELETE")).toHaveLength(1);
    expect(frame()).toContain('Deleted "Midnight Walk".');
    expect(frame()).toContain("Library - no tracks yet");
  });

  test("leaving the list or pressing Escape cancels deletion", async () => {
    const { app, quitCalls } = await mountApp();
    await app.controller.addTrack({ title: "Midnight Walk", artist: "North Harbor" });
    await settle(app);

    await setup.mockInput.pressKey("d");
    await setup.mockInput.pressTab();
    await focusOn(input("track-search"));
    await setup.mockInput.pressTab({ shift: true });
    await focusOn(byId("track-list"));
    await setup.mockInput.pressKey("y");
    await setup.flush();

    expect(frame()).not.toContain("y: confirm");
    expect(service.requests.filter((request) => request.method === "DELETE")).toHaveLength(0);

    await setup.mockInput.pressKey("d");
    await setup.mockInput.pressEscape();
    await Bun.sleep(100);
    await setup.flush();
    expect(frame()).not.toContain("y: confirm");
    expect(quitCalls()).toBe(0);
    await setup.mockInput.pressKey("y");
    expect(app.controller.snapshot.total).toBe(1);
    expect(service.requests.filter((request) => request.method === "DELETE")).toHaveLength(0);
  });

  test("the delete prompt stays visible after a validation error", async () => {
    const { app } = await mountApp();
    await app.controller.addTrack({ title: "Midnight Walk", artist: "North Harbor" });
    await app.controller.addTrack({ title: "", artist: "North Harbor" });
    await setup.flush();
    expect(frame()).toContain("Enter a non-blank title.");

    await setup.mockInput.pressKey("d");
    await setup.flush();
    expect(frame()).toContain("y: confirm  Esc: cancel");
    expect(frame()).toContain("Delete from library and all local playlists");
    expect(frame()).toContain('"Midnight Walk"');
    expect(service.requests.filter((request) => request.method === "DELETE")).toHaveLength(0);
  });

  test("Page Down reaches the oldest matching duplicate and deleting it restores the previous page", async () => {
    const { app } = await mountApp();
    const api = createTracksApi(new LocalApiClient({ port: service.port, token: MOCK_TOKEN }));
    const oldest = await api.createTrack({ title: "Same song", artist: "Same artist" });
    for (let i = 0; i < 50; ++i) {
      await api.createTrack({ title: "Same song", artist: "Same artist" });
    }
    await app.controller.search("same song");
    await settle(app);
    expect(frame()).toContain("1-50 of 51");

    await setup.mockInput.pressKey("\x1b[6~"); // Page Down
    await setup.waitFor(() => app.controller.snapshot.offset === 50);
    await setup.flush();
    expect(app.controller.snapshot.tracks).toEqual([oldest]);
    expect(frame()).toContain("51-51 of 51");

    await setup.mockInput.pressKey("\x1b[5~"); // Page Up
    await setup.waitFor(() => app.controller.snapshot.offset === 0);
    await setup.mockInput.pressKey("\x1b[6~");
    await setup.waitFor(() => app.controller.snapshot.offset === 50);
    await setup.mockInput.pressKey("d");
    await setup.mockInput.pressKey("y");
    await setup.waitFor(() => app.controller.snapshot.total === 50 && app.controller.snapshot.offset === 0);
    await setup.flush();

    expect(app.controller.snapshot.query).toBe("same song");
    expect(app.controller.snapshot.tracks).toHaveLength(50);
    expect(service.requests.filter((request) => request.method === "DELETE").map((request) => request.path))
      .toEqual(["/api/v1/tracks/" + oldest.id]);
  });

  test("f toggles the favorite marker on the selected track", async () => {
    const { app } = await mountApp();
    await app.controller.addTrack({ title: "Midnight Walk", artist: "North Harbor" });
    await settle(app);

    await setup.mockInput.pressKey("f");
    await setup.waitFor(() => app.controller.snapshot.tracks[0]?.favorite === true && !app.controller.snapshot.loading);
    await setup.flush();

    const favoritePuts = service.requests.filter((request) => request.path.endsWith("/favorite"));
    expect(favoritePuts).toHaveLength(1);
    expect(JSON.parse(favoritePuts[0]?.body ?? "{}")).toEqual({ favorite: true });
    expect(frame()).toContain("♥ Midnight Walk");
    expect(frame()).toContain('Marked "Midnight Walk" as a favorite.');

    await setup.mockInput.pressKey("f");
    await setup.waitFor(() => app.controller.snapshot.tracks[0]?.favorite === false && !app.controller.snapshot.loading);
    await setup.flush();

    const favoriteBodies = service.requests
      .filter((request) => request.path.endsWith("/favorite"))
      .map((request) => JSON.parse(request.body ?? "{}"));
    expect(favoriteBodies).toEqual([{ favorite: true }, { favorite: false }]);
    expect(frame()).not.toContain("♥");
    expect(frame()).toContain('Removed "Midnight Walk" from favorites.');
  });

  test("/ searches, Enter applies the filter and Escape in the search box clears it", async () => {
    const { app, quitCalls } = await mountApp();
    await app.controller.addTrack({ title: "Midnight Walk", artist: "North Harbor" });
    await app.controller.addTrack({ title: "River Bend", artist: "The Lanterns" });
    await settle(app);
    const search = input("track-search");

    await setup.mockInput.pressKey("/");
    await focusOn(search);
    await setup.mockInput.typeText("river");
    await setup.mockInput.pressEnter();
    await setup.waitFor(() => app.controller.snapshot.query === "river" && !app.controller.snapshot.loading);
    await setup.flush();

    expect(setup.renderer.currentFocusedRenderable).toBe(byId("track-list"));
    expect(frame()).toContain('Search "river" - 1 match');
    expect(frame()).toContain("River Bend");
    expect(frame()).not.toContain("Midnight Walk");
    expect(quitCalls()).toBe(0);
    const searches = service.requests.filter((request) => request.query.includes("q=river"));
    expect(searches.length).toBeGreaterThan(0);

    await setup.mockInput.pressKey("/");
    await focusOn(search);
    await setup.mockInput.pressEscape();
    await Bun.sleep(100);
    await setup.waitFor(() => app.controller.snapshot.query === "" && !app.controller.snapshot.loading);
    await setup.flush();

    expect(search.value).toBe("");
    expect(frame()).toContain("Library - 2 tracks");
    expect(setup.renderer.currentFocusedRenderable).toBe(byId("track-list"));
  });

  test("a search without matches says so", async () => {
    const { app } = await mountApp();
    await app.controller.addTrack({ title: "Midnight Walk", artist: "North Harbor" });
    await settle(app);

    await setup.mockInput.pressKey("/");
    await focusOn(input("track-search"));
    await setup.mockInput.typeText("nothing");
    await setup.mockInput.pressEnter();
    await setup.waitFor(() => app.controller.snapshot.query === "nothing" && !app.controller.snapshot.loading);
    await setup.flush();

    expect(frame()).toContain('Search "nothing" - no matches');
  });

  test("the cursor stays on the same track across a refresh", async () => {
    const { app } = await mountApp();
    await app.controller.addTrack({ title: "Midnight Walk", artist: "North Harbor" });
    await app.controller.addTrack({ title: "River Bend", artist: "The Lanterns" });
    await settle(app);
    const list = byId("track-list") as SelectRenderable;
    // Adding keeps the cursor on the track that was selected, here the first one added.
    expect((list.getSelectedOption()?.value as { title: string }).title).toBe("Midnight Walk");

    await setup.mockInput.pressArrow("up");
    await setup.waitFor(() => (list.getSelectedOption()?.value as { title: string }).title === "River Bend");

    await setup.mockInput.pressKey("r");
    await settle(app);

    expect((list.getSelectedOption()?.value as { title: string }).title).toBe("River Bend");
  });
});
