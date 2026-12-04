import { afterEach, expect, test } from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parsePlaylistFile, playlistFile, readPlaylistFile, writePlaylistFile } from "../../src/features/playlist-files/robin-json";

const playlist = { id: "local-playlist", name: "Glass Atlas" };
const track = { id: "local-a", title: "Ember", artist: "Copper Choir", favorite: true, createdAt: "local time" };
const other = { ...track, id: "local-b", title: "Harbor" };
const file = playlistFile(playlist, [track, other, track].map((track, i) => ({ id: "entry-" + i, track })));

test("the selected playlist uses file-local IDs and a minimal track table", () => {
  expect(file).toEqual({
    schemaVersion: 1,
    tracks: [{ id: "1", title: "Ember", artist: "Copper Choir" }, { id: "2", title: "Harbor", artist: "Copper Choir" }],
    playlists: [{ name: "Glass Atlas", trackIds: ["1", "2", "1"] }],
  });
  const parsed = parsePlaylistFile("\uFEFF" + JSON.stringify(file));
  expect(parsed.playlist.name).toBe(playlist.name);
  expect(parsed.source.items.map((item) => item.id)).toEqual(["1", "2", "1"]);
  expect(parsePlaylistFile(JSON.stringify(playlistFile(playlist, []))).source.items).toEqual([]);
});

test.each([
  ["truncated JSON", "{"], ["another version", JSON.stringify({ ...file, schemaVersion: 2 })],
  ["several playlists", JSON.stringify({ ...file, playlists: [...file.playlists, ...file.playlists] })],
  ["an unknown reference", JSON.stringify({ ...file, tracks: [] })],
  ["a duplicate track ID", JSON.stringify({ ...file, tracks: [...file.tracks, file.tracks[0]] })],
  ["a missing artist", JSON.stringify({ ...file, tracks: [{ id: "1", title: "Ember" }] })],
])("rejects %s", (_, contents) => {
  expect(() => parsePlaylistFile(contents)).toThrow();
});

let directory: string | undefined;
afterEach(async () => {
  if (directory) await rm(directory, { recursive: true, force: true });
  directory = undefined;
});

test("a destination remains intact until replacement is explicitly requested", async () => {
  directory = await mkdtemp(join(tmpdir(), "robin-file-"));
  const path = join(directory, "shared.json");
  await writeFile(path, "Original file");
  await expect(writePlaylistFile(path, file)).rejects.toMatchObject({ code: "EEXIST" });
  expect(await readFile(path, "utf8")).toBe("Original file");
  await writePlaylistFile(path, file, true);
  expect((await readPlaylistFile(path)).playlist.name).toBe("Glass Atlas");
});
