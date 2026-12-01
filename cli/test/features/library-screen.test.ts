import { afterEach, describe, expect, test } from "bun:test";
import { createTestRenderer, type TestRendererSetup } from "@opentui/core/testing";
import { InputRenderable, type Renderable } from "@opentui/core";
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

describe("library screen", () => {
  test("a pending load can finish after the renderer closes", async () => {
    setup = await createTestRenderer({ width: 80, height: 20 });
    const response = Promise.withResolvers<TrackPage>();
    const app = mountLibraryApp(setup.renderer, {
      listTracks: () => response.promise,
      createTrack: async () => { throw new Error("Unexpected createTrack call"); },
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

  test("Tab cycles through list, title and artist and wraps back to the list", async () => {
    const { app, quitCalls } = await mountApp();
    const list = byId("track-list");
    const title = input("track-title");
    const artist = input("track-artist");
    expect(setup.renderer.currentFocusedRenderable).toBe(list);

    await setup.mockInput.pressKey("a");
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
});
