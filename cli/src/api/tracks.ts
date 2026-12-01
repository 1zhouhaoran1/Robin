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
}

export interface CreateTrackInput {
  readonly title: string;
  readonly artist: string;
}

export interface TracksApi {
  createTrack(input: CreateTrackInput): Promise<Track>;
  listTracks(options?: ListTracksOptions): Promise<TrackPage>;
}

export function createTracksApi(client: LocalApiClient): TracksApi {
  return {
    createTrack: (input) => client.request<Track>({ method: "POST", path: "/tracks", body: input }),
    listTracks: (options = {}) =>
      client.request<TrackPage>({ path: "/tracks", query: { limit: options.limit, offset: options.offset } }),
  };
}
