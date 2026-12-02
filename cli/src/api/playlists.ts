import type { LocalApiClient } from "./client";
import type { Track } from "./tracks";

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
}

export function createPlaylistsApi(client: LocalApiClient): PlaylistsApi {
  return {
    list: (signal) => client.request({ path: "/playlists", signal }),
    entries: (id, signal) => client.request({ path: `/playlists/${encodeURIComponent(id)}/items`, signal }),
    create: (name) => client.request({ method: "POST", path: "/playlists", body: { name } }),
  };
}
