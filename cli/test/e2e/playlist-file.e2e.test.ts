import { expect, test } from "bun:test";
import { SelectRenderable } from "@opentui/core";
import { createTestRenderer, type TestRendererSetup } from "@opentui/core/testing";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LocalApiClient } from "../../src/api/client";
import { createPlaylistsApi } from "../../src/api/playlists";
import { createProviderPlaylistsApi } from "../../src/api/provider-playlists";
import { createProviderSignInApi } from "../../src/api/provider-sign-in";
import { createTracksApi } from "../../src/api/tracks";
import { resolveJava, resolveServerJar, startLocalService } from "../../src/runtime/local-service";
import { mountLibraryApp } from "../../src/tui/app";

const jar = resolveServerJar();

async function withLibrary(database: string, visit: (client: LocalApiClient) => Promise<void>) {
  const service = await startLocalService({
    launchCommand: [resolveJava(), "-jar", jar!, "--robin.library-path=" + database],
  });
  try {
    await visit(new LocalApiClient(service));
  } finally {
    await service.stop();
  }
}

async function showsFrame(setup: TestRendererSetup, text: string) {
  const deadline = performance.now() + 8000;
  do {
    await setup.flush();
    if (setup.captureCharFrame().includes(text)) return;
    await Bun.sleep(20);
  } while (performance.now() < deadline);
  throw new Error("Missing " + text + "\n" + setup.captureCharFrame());
}

async function withScreen(client: LocalApiClient, visit: (setup: TestRendererSetup) => Promise<void>) {
  await using setup = await createTestRenderer({ width: 100, height: 28 });
  const app = mountLibraryApp(setup.renderer, createTracksApi(client), {
    playlists: createPlaylistsApi(client), providerSignIn: createProviderSignInApi(client),
    providerPlaylists: createProviderPlaylistsApi(client), reduceMotion: true,
  });
  try {
    await visit(setup);
  } finally {
    app.destroy();
  }
}

test.skipIf(!jar)("share a selected playlist through a file between independent SQLite libraries", async () => {
  const directory = await mkdtemp(join(tmpdir(), "robin-share-"));
  const file = join(directory, "shared.json");
  const recipient = join(directory, "recipient.db");
  const name = "Amber Coast";
  const order = ["Ember", "Reed", "Ember"];
  let importedId = "";
  try {
    await withLibrary(join(directory, "sender.db"), async (client) => {
      const playlists = createPlaylistsApi(client);
      const tracks = createTracksApi(client);
      const selected = await playlists.create(name);
      const other = await playlists.create("Unshared playlist");
      const first = await tracks.createTrack({ title: "Ember", artist: "Copper Choir" });
      const second = await tracks.createTrack({ title: "Reed", artist: "Stone Bell" });
      await tracks.setFavorite(first.id, true);
      const unrelated = await tracks.createTrack({ title: "Unshared track", artist: "North Pier" });
      await playlists.append(other.id, unrelated.id);
      for (const track of [first, second, first]) await playlists.append(selected.id, track.id);
      await writeFile(file, "Previous contents");
      await withScreen(client, async (setup) => {
        const keys = setup.mockInput;
        const shows = (text: string) => showsFrame(setup, text);
        await shows("3 tracks");
        keys.pressEnter();
        await keys.pressArrow("down");
        await keys.pressArrow("down");
        keys.pressKey("x");
        await shows("Export “Amber Coast”");
        await keys.typeText(file);
        keys.pressEnter();
        await shows("3 entries");
        keys.pressKey("y");
        await shows("File exists");
        expect(await readFile(file, "utf8")).toBe("Previous contents");
        keys.pressKey("r");
        await shows("Saved playlist");
        await keys.pressEscape();
        await shows("3 tracks");
        const entries = setup.renderer.currentFocusedRenderable as SelectRenderable;
        expect(entries.id).toBe("playlist-entries");
        expect(entries.getSelectedIndex()).toBe(2);

        keys.pressKey("4");
        await shows("Export local playlist");
        await keys.pressArrow("up");
        keys.pressEnter();
        await shows("Choose a playlist to export");
        await keys.pressArrow("down");
        keys.pressEnter();
        await shows("Export “Unshared playlist”");
        await keys.pressEscape();
        await shows("Choose a playlist to export");
        expect((setup.renderer.currentFocusedRenderable as SelectRenderable).getSelectedIndex()).toBe(1);
      });
      expect(JSON.parse(await readFile(file, "utf8"))).toEqual({
        schemaVersion: 1,
        tracks: [{ id: "1", title: "Ember", artist: "Copper Choir" }, { id: "2", title: "Reed", artist: "Stone Bell" }],
        playlists: [{ name, trackIds: ["1", "2", "1"] }],
      });
    });

    await withLibrary(recipient, async (client) => {
      const tracks = createTracksApi(client);
      const playlists = createPlaylistsApi(client);
      await withScreen(client, async (setup) => {
        const keys = setup.mockInput;
        const shows = (text: string) => showsFrame(setup, text);
        await shows("No local playlists yet");
        keys.pressEnter();
        await shows("Open Robin JSON file");
        for (let i = 0; i < 3; i++) await keys.pressArrow("down");
        keys.pressEnter();
        await shows("Open a Robin JSON playlist file");
        await keys.typeText(file);
        keys.pressEnter();
        await shows("New 2 · Duplicate 1");
        await keys.pressEscape();
        await shows("Open a Robin JSON playlist file");
        expect((await tracks.listTracks()).total).toBe(0);
        expect((await playlists.list()).items).toEqual([]);

        keys.pressEscape();
        await shows("Choose a music platform or file");
        keys.pressEscape();
        await shows("No local playlists yet");
        keys.pressKey("4");
        await shows("> Open Robin JSON file");
        keys.pressEnter();
        await shows("Open a Robin JSON playlist file");
        await keys.typeText(file);
        keys.pressEnter();
        await shows("New 2 · Duplicate 1");
        await tracks.createTrack({ title: "Existing local track", artist: "North Pier" });
        const confirm = async () => {
          keys.pressKey("i");
          await shows("> Back to review");
          await keys.pressArrow("down");
          await shows("> Confirm import");
          keys.pressEnter();
        };
        await confirm();
        await shows("Refresh preview");
        expect((await playlists.list()).items).toEqual([]);
        keys.pressEnter();
        await shows("New 2 · Duplicate 1");
        await confirm();
        await shows("2 new tracks · 3 playlist entries");
        keys.pressEnter();
        await shows("Amber Coast  ·  3 tracks");
        const list = (await playlists.list()).items;
        expect(list.map((p) => p.name)).toEqual([name]);
        importedId = list[0]!.id;
      });
    });

    await withLibrary(recipient, async (client) => {
      const playlists = createPlaylistsApi(client);
      expect((await playlists.list()).items).toEqual([{ id: importedId, name }]);
      const { items } = await playlists.entries(importedId);
      expect(items.map(({ track }) => track.title)).toEqual(order);
      expect(items.map(({ track }) => track.artist)).toEqual(["Copper Choir", "Stone Bell", "Copper Choir"]);
      expect(items[0]!.track.id).toBe(items[2]!.track.id);
      expect(new Set(items.map((entry) => entry.id)).size).toBe(3);
      expect(items.every(({ track }) => !track.favorite)).toBe(true);
      expect((await createTracksApi(client).listTracks()).total).toBe(3);
    });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}, 150_000);
