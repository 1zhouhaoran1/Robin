import { expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createListeningHistoryApi, type ListeningEvent } from "../../src/api/listening-history";
import { createPlaylistsApi, type PlaylistEntry } from "../../src/api/playlists";
import { createProviderPlaylistsApi } from "../../src/api/provider-playlists";
import { createTracksApi, type Track } from "../../src/api/tracks";
import { resolveServerJar } from "../../src/runtime/local-service";
import { showsFrame, withLibrary, withScreen } from "../support/service-screen";

test.skipIf(!resolveServerJar())("review, cancel and merge a repeated playlist track, then reopen the library", async () => {
  const directory = await mkdtemp(join(tmpdir(), "robin-merge-"));
  const path = join(directory, "library.db");
  let playlist: string;
  let entries: readonly PlaylistEntry[];
  let history: readonly ListeningEvent[];
  let keep: Track;
  let remove: Track;
  const signal = new AbortController().signal;
  const tables = ["tracks", "playlists", "playlist_items", "listening_events", "track_sources", "library_state", "import_commits"];
  function snapshot() {
    using db = new Database(path, { readonly: true });
    return tables.map((table) => db.query("SELECT * FROM " + table + " ORDER BY rowid").all());
  }
  try {
    // Set ROBIN_MERGE_SEED_JAR to the V0.1 service for release-compatibility acceptance.
    await withLibrary(path, async (client) => {
      const imports = createProviderPlaylistsApi(client);
      const source = (id: string, title: string, album: string) => ({ id, title, album, artists: ["Finch"], durationMs: 12000 });
      const a = source("studio", "Meadow", "Studio");
      const b = source("demo", "Meadow Demo", "Demo");
      const c = source("unrelated", "Prelude", "Overture");
      const preview = await imports.preview("netease", [a, b, c, b, a], signal);
      const result = await imports.commit(preview.previewId, {
        decisions: ["add", "add", "add", "reuse", "reuse"], playlist: { action: "copy", name: "Reprises" },
      }, signal);
      playlist = result.playlistId!;
      entries = (await createPlaylistsApi(client).entries(playlist)).items;
      keep = entries[0]!.track;
      remove = entries[1]!.track;
      const tracks = createTracksApi(client);
      await tracks.setFavorite(remove.id, true);
      const listens = createListeningHistoryApi(client);
      await listens.recordListen(keep.id);
      await listens.recordListen(remove.id);
      history = (await listens.listEvents()).items;
      await tracks.updateTrack(remove.id, { title: "Meadow Outtake", artist: "North Pier" });
    }, process.env.ROBIN_MERGE_SEED_JAR || resolveServerJar());
    const before = snapshot();

    await withLibrary(path, async (client) => {
      await withScreen(client, async (setup) => {
        const keys = setup.mockInput;
        const shows = (text: string) => showsFrame(setup, text);
        keys.pressKey("2");
        await shows("Library - 3 tracks");
        // Anchor the outtake, then choose a second track outside the filtered library.
        keys.pressKey("/");
        await keys.typeText("Outtake");
        keys.pressEnter();
        await shows("1 match");
        async function review() {
          keys.pressKey("m");
          await shows("Select a duplicate of Meadow Outtake");
          keys.pressKey("/");
          await keys.typeText("Meadow");
          keys.pressEnter();
          await shows("1–2 of 2 tracks");
          keys.pressEnter();
          await shows("Keep: Meadow Outtake");
          keys.pressKey("s");
          await shows("Keep: Meadow — Finch");
          await shows("Remove: Meadow Outtake — North Pier");
          await shows("Result: favorite");
          await shows("Relink 2 playlist entries");
          await shows("Relink 1 listening event");
          await shows("all 2 platform sources");
          await shows("y: confirm");
        }
        await review();
        setup.resize(48, 14);
        await shows("y: confirm  Esc: cancel");
        await shows("s: swap");
        for (let row = 0; row < 40; row++) await keys.pressArrow("down");
        await shows("artists and times.");
        await shows("Esc: cancel");
        keys.pressEscape();
        setup.resize(100, 28);
        await shows("1 match");
        expect(snapshot()).toEqual(before);
        await review();
        keys.pressKey("y");
        await shows('Merged tracks. Kept "Meadow"');
      });
    });

    await withLibrary(path, async (client) => {
      const retained = { ...keep, favorite: true };
      const tracks = createTracksApi(client);
      expect(await tracks.getTrack(keep.id)).toEqual(retained);
      expect((await tracks.listTracks()).total).toBe(2);
      expect((await createPlaylistsApi(client).entries(playlist)).items).toEqual(entries.map((entry) =>
        ({ ...entry, track: [remove.id, keep.id].includes(entry.track.id) ? retained : entry.track })));
      expect((await createListeningHistoryApi(client).listEvents()).items).toEqual(history.map((event) =>
        ({ ...event, trackId: keep.id })));
      using db = new Database(path, { readonly: true });
      const sources = db.query("SELECT remote_id, track_id FROM track_sources WHERE platform = 'netease' ORDER BY remote_id").all();
      expect(sources).toEqual([
        { remote_id: "demo", track_id: keep.id }, { remote_id: "studio", track_id: keep.id },
        { remote_id: "unrelated", track_id: entries[2]!.track.id },
      ]);
      expect(db.query("SELECT album, duration_ms FROM tracks WHERE id = ?").get(keep.id)).toEqual({ album: "Studio", duration_ms: 12000 });
    });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}, 150_000);
