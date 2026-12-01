import { describe, expect, test } from "bun:test";
import { LocalApiClient } from "../../src/api/client";
import { createTracksApi } from "../../src/api/tracks";
import { MOCK_TOKEN, startMockTracksService } from "../support/mock-tracks-service";

describe("TracksApi", () => {
  test("createTrack posts the input and returns the stored track", async () => {
    const service = startMockTracksService();
    try {
      const api = createTracksApi(new LocalApiClient({ port: service.port, token: MOCK_TOKEN }));

      const track = await api.createTrack({ title: "Midnight Walk", artist: "North Harbor" });

      expect(track.title).toBe("Midnight Walk");
      expect(track.artist).toBe("North Harbor");
      expect(track.favorite).toBe(false);
      expect(track.id).toMatch(/^[0-9a-f-]{36}$/);
      expect(JSON.parse(service.requests[0]?.body ?? "{}")).toEqual({ title: "Midnight Walk", artist: "North Harbor" });
      expect(service.requests[0]?.method).toBe("POST");
      expect(service.requests[0]?.path).toBe("/api/v1/tracks");
    } finally {
      service.stop();
    }
  });

  test("listTracks omits paging parameters when none are given", async () => {
    const service = startMockTracksService();
    try {
      const api = createTracksApi(new LocalApiClient({ port: service.port, token: MOCK_TOKEN }));

      const page = await api.listTracks();

      expect(page).toEqual({ items: [], limit: 50, offset: 0, total: 0 });
      expect(service.requests[0]?.query).toBe("");
    } finally {
      service.stop();
    }
  });

  test("listTracks forwards limit and offset", async () => {
    const service = startMockTracksService();
    try {
      const api = createTracksApi(new LocalApiClient({ port: service.port, token: MOCK_TOKEN }));

      await api.listTracks({ limit: 2, offset: 5 });

      expect(service.requests[0]?.query).toBe("limit=2&offset=5");
    } finally {
      service.stop();
    }
  });
});
