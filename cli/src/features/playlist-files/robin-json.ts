import { randomUUID } from "node:crypto";
import { open, readFile, rename, unlink } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { Playlist, PlaylistEntry } from "../../api/playlists";
import type { ProviderPlaylistTracks, ProviderTrack } from "../../api/provider-playlists";

interface FileTrack {
  readonly id: string;
  readonly title: string;
  readonly artist: string;
}

interface RobinPlaylistFile {
  readonly schemaVersion: 1;
  readonly tracks: readonly FileTrack[];
  readonly playlists: readonly [{ readonly name: string; readonly trackIds: readonly string[] }];
}

export function playlistFile(playlist: Playlist, entries: readonly PlaylistEntry[]): RobinPlaylistFile {
  const tracks = new Map<string, FileTrack>();
  const trackIds = entries.map(({ track }) => {
    let item = tracks.get(track.id);
    if (!item) {
      item = { id: String(tracks.size + 1), title: track.title, artist: track.artist };
      tracks.set(track.id, item);
    }
    return item.id;
  });
  return { schemaVersion: 1, tracks: [...tracks.values()], playlists: [{ name: playlist.name, trackIds }] };
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function parsePlaylistFile(text: string) {
  let data: unknown;
  try {
    data = JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch {
    throw new Error("The file does not contain valid JSON.");
  }
  if (!record(data) || data.schemaVersion !== 1) throw new Error("Expected a Robin JSON v1 file.");
  if (!Array.isArray(data.tracks) || !Array.isArray(data.playlists) || data.playlists.length !== 1) {
    throw new Error("Expected a track table and one shared playlist.");
  }
  const playlist: unknown = data.playlists[0];
  if (!record(playlist) || typeof playlist.name !== "string" || !playlist.name.trim() ||
      [...playlist.name].length > 200 || !Array.isArray(playlist.trackIds)) {
    throw new Error("Expected a playlist name and an ordered list of track IDs.");
  }
  const tracks = new Map<string, ProviderTrack>();
  for (const track of data.tracks as unknown[]) {
    if (!record(track) || typeof track.id !== "string" || !track.id.trim() ||
        typeof track.title !== "string" || typeof track.artist !== "string") {
      throw new Error("Each track needs a file-local ID, title and artist.");
    }
    if (tracks.has(track.id)) throw new Error("The track table contains a repeated ID.");
    tracks.set(track.id, { id: track.id, title: track.title, artists: [track.artist], album: null, durationMs: null });
  }
  const items = playlist.trackIds.map((id: unknown) => {
    const track = typeof id === "string" ? tracks.get(id) : undefined;
    if (!track) throw new Error("A playlist entry refers to an unknown track.");
    return track;
  });
  const source: ProviderPlaylistTracks = { items, total: items.length, complete: true, warning: null };
  return { playlist: { id: "playlist", name: playlist.name, trackCount: items.length }, source };
}

export async function readPlaylistFile(path: string) {
  const bytes = await readFile(path);
  return parsePlaylistFile(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
}

/** Create exclusively. For a confirmed replacement, finish the new file before replacing the old one. */
export async function writePlaylistFile(path: string, data: RobinPlaylistFile, replace = false) {
  const output = replace ? join(dirname(path), ".robin-" + randomUUID() + ".tmp") : path;
  const content = JSON.stringify(data, null, 2) + "\n";
  const file = await open(output, "wx", 0o600);
  try {
    try {
      await file.writeFile(content, "utf8");
    } finally {
      await file.close();
    }
    if (replace) await rename(output, path);
  } catch (error) {
    await unlink(output).catch(() => {});
    throw error;
  }
}
