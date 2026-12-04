import type { LocalApiClient } from "./client";
import { providerPlaylistTracksPath, type MusicPlatform } from "./provider-sign-in";

export interface ProviderPlaylist {
  readonly id: string;
  readonly name: string;
  readonly trackCount: number | null;
}

export interface ProviderTrack {
  readonly id: string;
  readonly title: string;
  readonly artists: readonly string[];
  readonly album: string | null;
  readonly durationMs: number | null;
}

interface ProviderPlaylistWarning {
  readonly code: "count-mismatch" | "page-unavailable" | "track-unavailable" | "playlist-unconfirmed" | "playlist-changed";
  readonly message: string;
}

export type ProviderPlaylistTracks = {
  readonly items: readonly ProviderTrack[];
  readonly total: number;
} & (
  | { readonly complete: true; readonly warning: null }
  | { readonly complete: false; readonly warning: ProviderPlaylistWarning }
);

export interface ProviderPlaylistsApi {
  list(session: string, signal: AbortSignal): Promise<{ items: readonly ProviderPlaylist[] }>;
  tracks(session: string, playlist: string, signal: AbortSignal): Promise<ProviderPlaylistTracks>;
  preview(platform: MusicPlatform, items: readonly ProviderTrack[], signal: AbortSignal): Promise<ImportPreview>;
}

export interface ImportPreview {
  readonly entries: readonly {
    readonly category: "new" | "duplicate" | "uncertain" | "invalid";
    readonly reason: string;
    readonly sourcePosition: number | null;
    readonly localMatch: { id: string; title: string; artist: string; album: string | null; durationMs: number | null } | null;
  }[];
}

export function createProviderPlaylistsApi(client: LocalApiClient): ProviderPlaylistsApi {
  return {
    list: (session, signal) => client.request<{ items: readonly ProviderPlaylist[] }>({
      path: "/provider-sessions/" + encodeURIComponent(session) + "/playlists", signal,
    }),
    tracks: (session, playlist, signal) => client.request<ProviderPlaylistTracks>({
      path: providerPlaylistTracksPath(session, playlist), signal,
    }),
    preview: (platform, items, signal) => client.request<ImportPreview>({
      method: "POST", path: "/imports/preview", body: { platform, items }, signal,
    }),
  };
}
