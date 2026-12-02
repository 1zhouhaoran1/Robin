import type { LocalApiClient } from "./client";

export interface ListeningEvent {
  readonly id: number;
  readonly trackId: string | null;
  readonly title: string;
  readonly artist: string;
  readonly recordedAt: string;
}

export interface ListeningEventPage {
  readonly items: readonly ListeningEvent[];
  readonly limit: number;
  readonly offset: number;
  readonly total: number;
}

export interface ListeningHistoryApi {
  recordListen(trackId: string): Promise<ListeningEvent>;
  listEvents(options?: { readonly limit?: number; readonly offset?: number }): Promise<ListeningEventPage>;
}

export function createListeningHistoryApi(client: LocalApiClient): ListeningHistoryApi {
  return {
    recordListen: (trackId) =>
      client.request<ListeningEvent>({ method: "POST", path: "/listening-events", body: { trackId } }),
    listEvents: (options = {}) =>
      client.request<ListeningEventPage>({ path: "/listening-events", query: { limit: options.limit, offset: options.offset } }),
  };
}
