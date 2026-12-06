import type { LocalApiClient } from "./client";
import type { Track } from "./tracks";

/** A playlist may contain the same library track more than once. */
export function playlistEntryCount(count: number): string {
  return count + (count === 1 ? " playlist entry" : " playlist entries");
}

export interface Playlist {
  readonly id: string;
  readonly name: string;
}

export interface PlaylistEntry {
  readonly id: string;
  readonly track: Track;
}

export interface PlaylistsApi {
  list(signal?: AbortSignal): Promise<{ readonly items: readonly Playlist[] }>;
  entries(playlistId: string, signal?: AbortSignal): Promise<{ readonly items: readonly PlaylistEntry[] }>;
  create(name: string): Promise<Playlist>;
  rename(playlistId: string, name: string): Promise<Playlist>;
  delete(playlistId: string): Promise<void>;
  append(playlistId: string, trackId: string): Promise<PlaylistEntry>;
  remove(playlistId: string, entryId: string): Promise<void>;
}

export function createPlaylistsApi(client: LocalApiClient): PlaylistsApi {
  const playlistPath = (id: string) => "/playlists/" + encodeURIComponent(id);
  const entriesPath = (id: string) => playlistPath(id) + "/items";
  return {
    list: (signal) => client.request({ path: "/playlists", signal }),
    entries: (id, signal) => client.request({ path: entriesPath(id), signal }),
    create: (name) => client.request({ method: "POST", path: "/playlists", body: { name } }),
    rename: (id, name) => client.request({ method: "PATCH", path: playlistPath(id), body: { name } }),
    delete: (id) => client.request({ method: "DELETE", path: playlistPath(id) }),
    append: (id, trackId) => client.request({ method: "POST", path: entriesPath(id), body: { trackId } }),
    remove: (id, entryId) => client.request({ method: "DELETE", path: entriesPath(id) + "/" + encodeURIComponent(entryId) }),
  };
}
