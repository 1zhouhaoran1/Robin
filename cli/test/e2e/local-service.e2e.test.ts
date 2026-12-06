import { describe, expect, test } from "bun:test";
import { createTestRenderer } from "@opentui/core/testing";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { LocalApiClient, LocalApiProblem } from "../../src/api/client";
import { createListeningHistoryApi, type ListeningEvent } from "../../src/api/listening-history";
import { createPlaylistsApi } from "../../src/api/playlists";
import { createProviderPlaylistsApi } from "../../src/api/provider-playlists";
import { createTracksApi } from "../../src/api/tracks";
import { resolveServerJar, startLocalService } from "../../src/runtime/local-service";
import { mountLibraryApp } from "../../src/tui/app";
import { waitForLibrary } from "../support/wait-for-library";

/**
 * Launches the real Kotlin archive through the handshake, exactly as `robin` does.
 * Skipped when the archive has not been built; the CI e2e job builds it first.
 */

const jar = resolveServerJar();

/** The real service can take longer to respond than a test renderer's frame budget. */
async function waitForTui(predicate: () => boolean | Promise<boolean>, description: string): Promise<void> {
  const deadline = performance.now() + 8_000;
  while (!await predicate()) {
    if (performance.now() > deadline) throw new Error("Timed out waiting for " + description);
    await Bun.sleep(20);
  }
}

describe.skipIf(jar === null)("local service, end to end", () => {

  test("Transfer cancels, refreshes a stale preview and opens the confirmed ordered copy", async () => {
    const directory = mkdtempSync(path.join(tmpdir(), "robin-preview-"));
    const previousLibrary = process.env.ROBIN_LIBRARY_PATH;
    process.env.ROBIN_LIBRARY_PATH = path.join(directory, "robin.db");
    try {
      const service = await startLocalService();
      try {
        const client = new LocalApiClient({ port: service.port, token: service.token });
        const tracks = createTracksApi(client);
        const playlists = createPlaylistsApi(client);
        const history = createListeningHistoryApi(client);
        const saved = await tracks.createTrack({ title: "Night Train", artist: "Juniper" });
        await tracks.setFavorite(saved.id, true);
        await history.recordListen(saved.id);
        const existing = await playlists.create("Local set");
        await playlists.append(existing.id, saved.id);
        await playlists.append(existing.id, saved.id);
        const snapshot = () => Promise.all([tracks.listTracks(), playlists.list(), playlists.entries(existing.id), history.listEvents()]);
        const before = await snapshot();

        const first = { id: "a", title: "Glass Orchard", artists: ["Juniper"], album: null, durationMs: null };
        const items = [first, { ...first, id: "b", title: "NIGHT　TRAIN" }, first, { ...first, id: "c", artists: [] }];
        await using setup = await createTestRenderer({ width: 72, height: 24 });
        const app = mountLibraryApp(setup.renderer, tracks, {
          playlists, history, reduceMotion: true,
          providerSignIn: {
            start: async (platform) => ({ id: "session", platform, status: "authorized" }),
            poll: async () => { throw new Error("Unexpected poll"); },
            cancel: async () => {}, clearSavedCredential: async () => { throw new Error("Unexpected clear"); },
          },
          providerPlaylists: {
            ...createProviderPlaylistsApi(client),
            list: async () => ({ items: [{ id: "one", name: "Remote set", trackCount: 5 }] }),
            tracks: async () => ({ items, total: 5, complete: false,
              warning: { code: "track-unavailable", message: "One track unavailable." } }),
          },
        });
        try {
          const keys = setup.mockInput;
          async function shows(...parts: string[]) {
            await waitForTui(async () => {
              await setup.flush();
              const frame = setup.captureCharFrame();
              return parts.every((part) => frame.includes(part));
            }, parts.join(" and "));
          }
          keys.pressKey("4");
          await shows("Choose a music platform");
          keys.pressEnter();
          await shows("> Remote set");
          keys.pressEnter();
          await shows("Incomplete playlist", "p Preview import");
          await keys.pressArrow("down");
          keys.pressKey("p");
          await shows("Import preview", "Create ordered copy", "New 1 · Duplicate 1", "Uncertain 1 · Invalid 1",
            "Partial: 4 of 5", "One track unavailable.", "1. Add track", "2. Hold for review", "3. Reuse track", "4. Skip playlist entry");
          expect(await snapshot()).toEqual(before);
          await keys.pressArrow("down");
          keys.pressEnter();
          await shows("title and artist only", "Library: Night Train", saved.id);
          await keys.pressEscape();
          await shows("> 2. Hold for review");
          await keys.pressArrow("down");
          keys.pressEnter();
          await shows("Repeated source ID", "See playlist entry #1");
          await keys.pressEscape();
          await shows("> 3. Reuse track");
          await keys.pressArrow("down");
          keys.pressEnter();
          await shows("Skip playlist entry", "Enter a non-blank artist");
          expect(await snapshot()).toEqual(before);
          await keys.pressEscape();
          await shows("> 4. Skip playlist entry");
          await keys.pressEscape();
          await shows("Incomplete playlist", "> 2. NIGHT");
          expect(await snapshot()).toEqual(before);

          keys.pressKey("p");
          await shows("Import preview", "i Confirm import");
          await tracks.createTrack({ title: "Separate edit", artist: "Finch" });
          keys.pressKey("i");
          await shows("> Back to review", "Partial: 4 of 5");
          await keys.pressArrow("down");
          await shows("> Confirm import");
          keys.pressEnter();
          await shows("The import preview is out of date.", "Enter Preview import");
          keys.pressEnter();
          await shows("Import preview", "i Confirm import");
          keys.pressKey("i");
          await shows("> Back to review", "Add 1 · Reuse 1 · Skip 2");
          await keys.pressArrow("down");
          await shows("> Confirm import");
          keys.pressEnter();
          await shows("Imported · 1 new track · 2 playlist entries", "Open local playlist");
          keys.pressEnter();
          await shows("Remote set", "2 playlist entries", "Glass Orchard");
          const copy = (await playlists.list()).items.find((item) => item.name === "Remote set")!;
          const entries = (await playlists.entries(copy.id)).items;
          expect(entries.map((entry) => entry.track.title)).toEqual(["Glass Orchard", "Glass Orchard"]);
          expect(entries[0]!.track.id).toBe(entries[1]!.track.id);
        } finally {
          app.destroy();
        }
      } finally {
        await service.stop();
      }
    } finally {
      if (previousLibrary === undefined) delete process.env.ROBIN_LIBRARY_PATH;
      else process.env.ROBIN_LIBRARY_PATH = previousLibrary;
      rmSync(directory, { recursive: true, force: true });
    }
  }, 60_000);

  test(
    "OpenTUI manages playlist names and individual ordered entries across a restart",
    async () => {
      const previousLibrary = process.env.ROBIN_LIBRARY_PATH;
      const directory = mkdtempSync(path.join(tmpdir(), "robin-edit-playlist-e2e-"));
      process.env.ROBIN_LIBRARY_PATH = path.join(directory, "robin.db");
      try {
        async function withPlaylistScreen(run: (
          setup: Awaited<ReturnType<typeof createTestRenderer>>,
          tracks: ReturnType<typeof createTracksApi>,
          playlists: ReturnType<typeof createPlaylistsApi>,
          shows: (...parts: string[]) => Promise<void>,
        ) => Promise<void>) {
          const service = await startLocalService();
          try {
            const client = new LocalApiClient({ port: service.port, token: service.token });
            const tracks = createTracksApi(client);
            const playlists = createPlaylistsApi(client);
            await using setup = await createTestRenderer({ width: 72, height: 26 });
            const app = mountLibraryApp(setup.renderer, tracks, { playlists, reduceMotion: true });
            try {
              const shows = async (...parts: string[]) => {
                try {
                  await waitForTui(async () => {
                    await setup.flush();
                    const frame = setup.captureCharFrame();
                    return parts.every((part) => frame.includes(part));
                  }, parts.join(" and "));
                } catch (error) {
                  throw new Error(`${error}\n${setup.captureCharFrame()}`, { cause: error });
                }
              };
              await run(setup, tracks, playlists, shows);
            } finally {
              app.destroy();
            }
          } finally {
            await service.stop();
          }
        }

        let playlistId: string;
        let remainingIds: string[];
        let sourceIds: string[];
        await withPlaylistScreen(async (setup, tracks, playlists, shows) => {
          const keys = setup.mockInput;
          const first = await tracks.createTrack({ title: "Juniper Path", artist: "Trail Duo" });
          const second = await tracks.createTrack({ title: "Evening Bells", artist: "City Ensemble" });
          sourceIds = [first.id, second.id, first.id];
          await shows("No local playlists yet.");
          keys.pressKey("n");
          await shows("New playlist");
          await keys.typeText("Early Draft");
          keys.pressEnter();
          await shows("Early Draft", "Playlist created.", "e Rename");
          keys.pressKey("e");
          await shows("Rename Early Draft");
          await keys.typeText("Evening Walk");
          keys.pressEnter();
          await shows("Evening Walk", "Playlist renamed.");
          const { items } = await playlists.list();
          expect(items.map((item) => item.name)).toEqual(["Evening Walk"]);
          playlistId = items[0]!.id;

          keys.pressEnter();
          await shows("No playlist entries yet.");
          const appendViaSearch = async (title: string, count: number) => {
            keys.pressKey("a");
            await shows("Add a track to Evening Walk");
            keys.pressKey("/");
            await waitForTui(
              () => setup.renderer.currentFocusedRenderable?.id === "playlist-track-search", "track search focus",
            );
            await keys.typeText(title);
            keys.pressEnter();
            await shows(title, "1 of 1 tracks");
            keys.pressEnter();
            await shows(`${count} playlist ${count === 1 ? "entry" : "entries"}`, "Playlist entry added.");
          };
          await appendViaSearch(first.title, 1);
          await appendViaSearch(second.title, 2);
          await appendViaSearch(first.title, 3);
          await appendViaSearch(first.title, 4);

          const { items: ordered } = await playlists.entries(playlistId);
          expect(ordered.map((item) => item.track.id)).toEqual([...sourceIds, first.id]);
          expect(new Set(ordered.map((item) => item.id)).size).toBe(4);
          keys.pressKey("d");
          await shows("Remove playlist entry 4", "Other playlist entries and the library track stay.", "y Confirm   Esc Cancel");
          keys.pressEscape();
          await Bun.sleep(100);
          await shows("4 playlist entries");
          expect((await playlists.entries(playlistId)).items).toEqual(ordered);

          keys.pressKey("d");
          await shows("Remove playlist entry 4", "y Confirm");
          keys.pressKey("y");
          await shows("3 playlist entries", "Playlist entry removed.");
          const { items: retained } = await playlists.entries(playlistId);
          remainingIds = ordered.slice(0, 3).map((item) => item.id);
          expect(retained.map((item) => item.id)).toEqual(remainingIds);
        });

        await withPlaylistScreen(async (setup, tracks, playlists, shows) => {
          const keys = setup.mockInput;
          await shows("Evening Walk");
          keys.pressEnter();
          await shows("3 playlist entries", "Juniper Path", "Evening Bells");
          const { items } = await playlists.entries(playlistId!);
          expect(items.map((item) => item.id)).toEqual(remainingIds!);
          expect(items.map((item) => item.track.id)).toEqual(sourceIds!);
          const frame = setup.captureCharFrame();
          const first = frame.match(/1\s+Juniper Path/u)?.index ?? -1;
          const second = frame.match(/2\s+Evening Bells/u)?.index ?? -1;
          const third = frame.match(/3\s+Juniper Path/u)?.index ?? -1;
          expect(first).toBeGreaterThanOrEqual(0);
          expect(second).toBeGreaterThan(first);
          expect(third).toBeGreaterThan(second);

          keys.pressEscape();
          await Bun.sleep(100);
          keys.pressKey("d");
          await shows("Delete playlist", "Saved tracks stay in the library.");
          keys.pressEscape();
          await Bun.sleep(100);
          expect((await playlists.list()).items).toHaveLength(1);
          keys.pressKey("d");
          await shows("Delete playlist", "y Confirm");
          keys.pressKey("y");
          await shows("No local playlists yet.");
          expect((await playlists.list()).items).toHaveLength(0);
          expect((await tracks.listTracks()).total).toBe(2);
        });
      } finally {
        if (previousLibrary === undefined) delete process.env.ROBIN_LIBRARY_PATH;
        else process.env.ROBIN_LIBRARY_PATH = previousLibrary;
        rmSync(directory, { recursive: true, force: true });
      }
    },
    120_000,
  );
  test(
    "the CLI saves a track and the TUI shows it after restarting the service",
    async () => {
      const previousLibrary = process.env.ROBIN_LIBRARY_PATH;
      const directory = mkdtempSync(path.join(tmpdir(), "robin-e2e-"));
      process.env.ROBIN_LIBRARY_PATH = path.join(directory, "robin.db");
      try {
        const cli = path.join(import.meta.dir, "../../src/main.ts");
        const command = Bun.spawn([process.execPath, cli, "track", "add", "Midnight Walk", "--help"], {
          env: process.env,
          stdout: "pipe",
          stderr: "pipe",
          timeout: 45_000,
        });
        const [stdout, stderr, exitCode] = await Promise.all([
          new Response(command.stdout).text(),
          new Response(command.stderr).text(),
          command.exited,
        ]);
        if (exitCode !== 0) throw new Error(`track add exited with ${exitCode}: ${stderr}`);
        const created = JSON.parse(stdout);
        expect(created).toMatchObject({ title: "Midnight Walk", artist: "--help" });

        const service = await startLocalService();
        try {
          const setup = await createTestRenderer({ width: 80, height: 20 });
          const tracks = createTracksApi(new LocalApiClient({ port: service.port, token: service.token }));
          const app = mountLibraryApp(setup.renderer, tracks);
          try {
            await waitForLibrary(app.controller);
            await setup.flush();
            expect(app.controller.snapshot.tracks).toEqual([created]);
            expect(setup.captureCharFrame()).toContain("Midnight Walk");

            await service.stop();
            expect(await service.exited).toBe(0);
            await setup.mockInput.pressKey("r");
            await waitForLibrary(app.controller);
            await setup.flush();
            expect(setup.captureCharFrame()).toContain("Robin's local service is not responding.");
          } finally {
            app.destroy();
            await setup.dispose();
          }
        } finally {
          await service.stop();
        }
      } finally {
        if (previousLibrary === undefined) delete process.env.ROBIN_LIBRARY_PATH;
        else process.env.ROBIN_LIBRARY_PATH = previousLibrary;
        rmSync(directory, { recursive: true, force: true });
      }
    },
    90_000,
  );

  test(
    "library edits, favorites and deletion from the TUI survive a service restart",
    async () => {
      const previousLibrary = process.env.ROBIN_LIBRARY_PATH;
      const directory = mkdtempSync(path.join(tmpdir(), "robin-manage-e2e-"));
      process.env.ROBIN_LIBRARY_PATH = path.join(directory, "robin.db");
      try {
        const first = await startLocalService();
        let keptId: string;
        let removedId: string;
        let createdAt: string;
        let playlistItemsPath: string;
        try {
          const client = new LocalApiClient({ port: first.port, token: first.token });
          const api = createTracksApi(client);
          const kept = await api.createTrack({ title: "Midnight Walk", artist: "North Harbor" });
          const removed = await api.createTrack({ title: "Removed Track", artist: "A" });
          keptId = kept.id;
          removedId = removed.id;
          createdAt = kept.createdAt;
          const playlist = await client.request<{ id: string }>({
            method: "POST", path: "/playlists", body: { name: "Evening Walk" },
          });
          playlistItemsPath = "/playlists/" + playlist.id + "/items";
          for (const trackId of [removedId, keptId, removedId]) {
            await client.request({ method: "POST", path: playlistItemsPath, body: { trackId } });
          }

          const setup = await createTestRenderer({ width: 80, height: 20 });
          const app = mountLibraryApp(setup.renderer, api);
          const keys = setup.mockInput;
          try {
            await waitForLibrary(app.controller);
            keys.pressKey("/");
            await keys.typeText("midnight");
            keys.pressEnter();
            await waitForTui(
              () => !app.controller.snapshot.loading && app.controller.snapshot.tracks[0]?.id === keptId,
              "the search result",
            );

            keys.pressKey("e");
            await keys.typeText(" (Remaster)");
            keys.pressEnter();
            keys.pressEnter();
            await waitForTui(
              () => !app.controller.snapshot.loading &&
                app.controller.snapshot.tracks[0]?.title === "Midnight Walk (Remaster)" &&
                setup.renderer.currentFocusedRenderable?.id === "track-list",
              "the saved edit",
            );
            keys.pressKey("f");
            await waitForTui(
              () => !app.controller.snapshot.loading && app.controller.snapshot.tracks[0]?.favorite === true,
              "the favorite marker",
            );

            keys.pressKey("/");
            keys.pressEscape();
            await waitForTui(
              () => !app.controller.snapshot.loading && app.controller.snapshot.query === "",
              "the cleared search",
            );
            keys.pressKey("/");
            await keys.typeText("removed");
            keys.pressEnter();
            await waitForTui(
              () => !app.controller.snapshot.loading && app.controller.snapshot.tracks[0]?.id === removedId,
              "the track to delete",
            );

            keys.pressKey("d");
            keys.pressKey("d");
            keys.pressKey("\x1b[100;1:2u");
            await setup.flush();
            expect(setup.captureCharFrame()).toContain("y: confirm");
            expect(setup.captureCharFrame()).toContain("Delete from library and all local playlists");
            expect((await api.getTrack(removedId)).title).toBe("Removed Track");
            keys.pressTab();
            await waitForTui(() => setup.renderer.currentFocusedRenderable?.id === "track-search", "search focus");
            keys.pressTab({ shift: true });
            await waitForTui(() => setup.renderer.currentFocusedRenderable?.id === "track-list", "list focus");
            keys.pressKey("y");
            expect((await api.getTrack(removedId)).title).toBe("Removed Track");

            keys.pressKey("d");
            keys.pressKey("y");
            await waitForTui(() => !app.controller.snapshot.loading && app.controller.snapshot.total === 0, "deletion");
            expect((await api.listTracks()).total).toBe(1);
          } finally {
            app.destroy();
            await setup.dispose();
          }
        } finally {
          await first.stop();
        }
        expect(await first.exited).toBe(0);

        const second = await startLocalService();
        try {
          const client = new LocalApiClient({ port: second.port, token: second.token });
          const api = createTracksApi(client);
          const page = await api.listTracks();
          expect(page.total).toBe(1);
          expect(page.items[0]).toMatchObject({
            id: keptId,
            title: "Midnight Walk (Remaster)",
            artist: "North Harbor",
            favorite: true,
            createdAt,
          });
          expect((await api.listTracks({ q: "REMASTER" })).total).toBe(1);
          const setup = await createTestRenderer({ width: 80, height: 20 });
          const app = mountLibraryApp(setup.renderer, api);
          try {
            await waitForLibrary(app.controller);
            await setup.flush();
            expect(setup.captureCharFrame()).toContain("♥ Midnight Walk (Remaster)");
          } finally {
            app.destroy();
            await setup.dispose();
          }
          const missing = await api.getTrack(removedId).catch((caught: unknown) => caught);
          expect(missing).toBeInstanceOf(LocalApiProblem);
          expect((missing as LocalApiProblem).status).toBe(404);
          const playlist = await client.request<{ items: { track: { id: string } }[] }>({ path: playlistItemsPath });
          expect(playlist.items.map((item) => item.track.id)).toEqual([keptId]);
        } finally {
          await second.stop();
        }
      } finally {
        if (previousLibrary === undefined) delete process.env.ROBIN_LIBRARY_PATH;
        else process.env.ROBIN_LIBRARY_PATH = previousLibrary;
        rmSync(directory, { recursive: true, force: true });
      }
    },
    120_000,
  );

  test(
    "explicit and TUI listens remain newest first after deleting the track and restarting",
    async () => {
      const directory = mkdtempSync(path.join(tmpdir(), "robin-history-e2e-"));
      const previousLibrary = process.env.ROBIN_LIBRARY_PATH;
      process.env.ROBIN_LIBRARY_PATH = path.join(directory, "robin.db");
      try {
        const first = await startLocalService();
        let recorded: readonly ListeningEvent[];
        try {
          const client = new LocalApiClient({ port: first.port, token: first.token });
          const tracks = createTracksApi(client);
          const history = createListeningHistoryApi(client);
          const track = await tracks.createTrack({ title: "Midnight Walk", artist: "North Harbor" });
          const setup = await createTestRenderer({ width: 80, height: 20 });
          const app = mountLibraryApp(setup.renderer, tracks, { history });
          const keys = setup.mockInput;
          try {
            await waitForLibrary(app.controller);
            keys.pressKey("h");
            await waitForTui(async () => {
              await setup.renderOnce();
              return setup.captureCharFrame().includes("No listens recorded yet.");
            }, "empty history");
            keys.pressEscape();
            await waitForTui(() => setup.renderer.currentFocusedRenderable?.id === "track-list", "library focus");

            const cli = path.join(import.meta.dir, "../../src/main.ts");
            const command = Bun.spawn([process.execPath, cli, "history", "record", track.id], {
              env: process.env,
              stdout: "pipe",
              stderr: "pipe",
              timeout: 45_000,
            });
            const [stdout, stderr, exitCode] = await Promise.all([
              new Response(command.stdout).text(),
              new Response(command.stderr).text(),
              command.exited,
            ]);
            if (exitCode !== 0) throw new Error(`history record exited with ${exitCode}: ${stderr}`);
            const original = JSON.parse(stdout) as ListeningEvent;
            expect(original).toMatchObject({ trackId: track.id, title: "Midnight Walk", artist: "North Harbor" });

            await tracks.updateTrack(track.id, { title: "Morning Walk", artist: "South Harbor" });
            keys.pressKey("l");
            await waitForTui(() => app.controller.snapshot.notice?.includes("Morning Walk") === true, "the recorded listen");
            recorded = (await history.listEvents()).items;
            expect(recorded).toEqual([
              expect.objectContaining({ trackId: track.id, title: "Morning Walk", artist: "South Harbor" }),
              original,
            ]);

            keys.pressKey("d");
            keys.pressKey("y");
            await waitForTui(() => !app.controller.snapshot.loading && app.controller.snapshot.total === 0, "track deletion");
            expect((await tracks.listTracks()).items).toEqual([]);
          } finally {
            app.destroy();
            await setup.dispose();
          }
        } finally {
          await first.stop();
        }

        const second = await startLocalService();
        try {
          const client = new LocalApiClient({ port: second.port, token: second.token });
          const history = createListeningHistoryApi(client);
          expect((await history.listEvents()).items).toEqual(recorded.map((event) => ({ ...event, trackId: null })));
          const setup = await createTestRenderer({ width: 80, height: 20 });
          const app = mountLibraryApp(setup.renderer, createTracksApi(client), { history });
          try {
            await waitForLibrary(app.controller);
            setup.mockInput.pressKey("h");
            await waitForTui(async () => {
              await setup.renderOnce();
              return setup.captureCharFrame().includes("Midnight Walk");
            }, "the retained history");
            const frame = setup.captureCharFrame();
            expect(frame).toContain("Listening history");
            expect(frame).not.toContain("Library - no tracks yet");
            expect(frame).toContain("Morning Walk");
            expect(frame.indexOf("Morning Walk")).toBeLessThan(frame.indexOf("Midnight Walk"));
            expect(frame).toContain(`${recorded[0]?.recordedAt}  ·  South Harbor`);
            expect(frame).toContain(`${recorded[1]?.recordedAt}  ·  North Harbor`);
          } finally {
            app.destroy();
            await setup.dispose();
          }
        } finally {
          await second.stop();
        }
      } finally {
        if (previousLibrary === undefined) delete process.env.ROBIN_LIBRARY_PATH;
        else process.env.ROBIN_LIBRARY_PATH = previousLibrary;
        rmSync(directory, { recursive: true, force: true });
      }
    },
    120_000,
  );

  test(
    "a wrong token is rejected by the real service",
    async () => {
      const previousLibrary = process.env.ROBIN_LIBRARY_PATH;
      const directory = mkdtempSync(path.join(tmpdir(), "robin-e2e-"));
      process.env.ROBIN_LIBRARY_PATH = path.join(directory, "robin.db");
      try {
        const service = await startLocalService();
        try {
          const error = await createTracksApi(
            new LocalApiClient({ port: service.port, token: "not-the-launch-token" }),
          ).listTracks().catch((caught: unknown) => caught);

          expect(error).toBeInstanceOf(LocalApiProblem);
          expect((error as LocalApiProblem).status).toBe(401);
          expect((error as LocalApiProblem).type).toBe("urn:robin:problem:unauthorized");
        } finally {
          await service.stop();
        }
      } finally {
        if (previousLibrary === undefined) delete process.env.ROBIN_LIBRARY_PATH;
        else process.env.ROBIN_LIBRARY_PATH = previousLibrary;
        rmSync(directory, { recursive: true, force: true });
      }
    },
    60_000,
  );

  test.each([
    ["netease", "NetEase Cloud Music"],
    ["qq-music", "QQ Music"],
    ["kugou", "Kugou Music"],
  ])(
    "the %s logout command runs through the shared service handshake",
    async (platform, name) => {
      const directory = mkdtempSync(path.join(tmpdir(), "robin-provider-e2e-"));
      try {
        const cli = path.join(import.meta.dir, "../../src/main.ts");
        const command = Bun.spawn([process.execPath, cli, platform, "logout"], {
          env: {
            ...process.env,
            ROBIN_LIBRARY_PATH: path.join(directory, "robin.db"),
            ROBIN_DATA_DIR: directory,
          },
          stdout: "pipe",
          stderr: "pipe",
          timeout: 45_000,
        });
        const [stdout, stderr, exitCode] = await Promise.all([
          new Response(command.stdout).text(),
          new Response(command.stderr).text(),
          command.exited,
        ]);
        expect(exitCode).toBe(0);
        expect(stdout).toBe("");
        expect(stderr).toContain(`Cleared the saved ${name} sign-in.`);
      } finally {
        rmSync(directory, { recursive: true, force: true });
      }
    },
    60_000,
  );
});
