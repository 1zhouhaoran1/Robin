import type { LocalApiClient } from "./client";

/** A saved track as returned by the local API. Mirrors `Track` in `openapi/robin-v1.yaml`. */
export interface Track {
  readonly id: string;
  readonly title: string;
  readonly artist: string;
  readonly favorite: boolean;
  /** Time when the service stored the track, as an ISO 8601 UTC string. */
  readonly createdAt: string;
}

/** One page of the library. `total` counts all tracks before paging. */
export interface TrackPage {
  readonly items: readonly Track[];
  readonly limit: number;
  readonly offset: number;
  readonly total: number;
}

export interface ListTracksOptions {
  /** From 1 to 100; the service defaults to 50. */
  readonly limit?: number;
  readonly offset?: number;
  /** Case-insensitive substring search over title and artist; whitespace runs count as one space. */
  readonly q?: string;
}

export interface CreateTrackInput {
  readonly title: string;
  readonly artist: string;
}

/** The editable text fields; favorite state and creation time are kept by the service. */
export interface UpdateTrackInput {
  readonly title: string;
  readonly artist: string;
}

export interface MergeRecord {
  readonly track: Track;
  readonly album: string | null;
  readonly genre: string | null;
  readonly durationMs: number | null;
  readonly isrc: string | null;
  readonly playlistEntries: number;
  readonly listeningEvents: number;
  readonly sources: number;
}

export interface MergePreview {
  readonly keep: MergeRecord;
  readonly remove: MergeRecord;
  readonly version: string;
}

export interface TracksApi {
  previewMerge(keep: string, remove: string): Promise<MergePreview>;
  confirmMerge(keep: string, remove: string, version: string): Promise<Track>;
  createTrack(input: CreateTrackInput): Promise<Track>;
  listTracks(options?: ListTracksOptions): Promise<TrackPage>;
  getTrack(id: string): Promise<Track>;
  updateTrack(id: string, input: UpdateTrackInput): Promise<Track>;
  deleteTrack(id: string): Promise<void>;
  setFavorite(id: string, favorite: boolean): Promise<Track>;
}

export function createTracksApi(client: LocalApiClient): TracksApi {
  const mergePath = (keep: string, remove: string) =>
    `/tracks/${encodeURIComponent(keep)}/merge/${encodeURIComponent(remove)}`;
  return {
    previewMerge: (keep, remove) => client.request({ path: mergePath(keep, remove) }),
    confirmMerge: (keep, remove, version) => client.request({ method: "POST", path: mergePath(keep, remove), body: { version } }),
    createTrack: (input) => client.request<Track>({ method: "POST", path: "/tracks", body: input }),
    listTracks: (options = {}) =>
      client.request<TrackPage>({ path: "/tracks", query: { limit: options.limit, offset: options.offset, q: options.q } }),
    getTrack: (id) => client.request<Track>({ path: `/tracks/${encodeURIComponent(id)}` }),
    updateTrack: (id, input) => client.request<Track>({ method: "PUT", path: `/tracks/${encodeURIComponent(id)}`, body: input }),
    deleteTrack: (id) => client.request<void>({ method: "DELETE", path: `/tracks/${encodeURIComponent(id)}` }),
    setFavorite: (id, favorite) =>
      client.request<Track>({ method: "PUT", path: `/tracks/${encodeURIComponent(id)}/favorite`, body: { favorite } }),
  };
}