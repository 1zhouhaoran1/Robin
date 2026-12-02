import { describe, expect, test } from "bun:test";
import { LocalApiClient, LocalApiProblem } from "../../src/api/client";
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

  test("listTracks forwards the search text and returns only matches", async () => {
    const service = startMockTracksService();
    try {
      const api = createTracksApi(new LocalApiClient({ port: service.port, token: MOCK_TOKEN }));
      await api.createTrack({ title: "Midnight Walk", artist: "North Harbor" });
      await api.createTrack({ title: "River Bend", artist: "The Lanterns" });

      const page = await api.listTracks({ q: "north" });

      expect(service.requests[2]?.query).toBe("q=north");
      expect(page.total).toBe(1);
      expect(page.items[0]?.title).toBe("Midnight Walk");
    } finally {
      service.stop();
    }
  });

  test("getTrack reads one track by ID", async () => {
    const service = startMockTracksService();
    try {
      const api = createTracksApi(new LocalApiClient({ port: service.port, token: MOCK_TOKEN }));
      const created = await api.createTrack({ title: "Midnight Walk", artist: "North Harbor" });

      const read = await api.getTrack(created.id);

      expect(read).toEqual(created);
      expect(service.requests[1]?.method).toBe("GET");
      expect(service.requests[1]?.path).toBe(`/api/v1/tracks/${created.id}`);
    } finally {
      service.stop();
    }
  });

  test("updateTrack sends a PUT and keeps the favorite state and creation time", async () => {
    const service = startMockTracksService();
    try {
      const api = createTracksApi(new LocalApiClient({ port: service.port, token: MOCK_TOKEN }));
      const created = await api.createTrack({ title: "Midnight Walk", artist: "North Harbor" });
      await api.setFavorite(created.id, true);

      const updated = await api.updateTrack(created.id, { title: "Midnight Walk (Remaster)", artist: "North Harbor" });

      expect(updated.id).toBe(created.id);
      expect(updated.title).toBe("Midnight Walk (Remaster)");
      expect(updated.favorite).toBe(true);
      expect(updated.createdAt).toBe(created.createdAt);
      const put = service.requests.find((request) => request.method === "PUT" && !request.path.endsWith("/favorite"));
      expect(put?.path).toBe(`/api/v1/tracks/${created.id}`);
      expect(JSON.parse(put?.body ?? "{}")).toEqual({ title: "Midnight Walk (Remaster)", artist: "North Harbor" });
    } finally {
      service.stop();
    }
  });

  test("deleteTrack sends a DELETE and resolves without a body", async () => {
    const service = startMockTracksService();
    try {
      const api = createTracksApi(new LocalApiClient({ port: service.port, token: MOCK_TOKEN }));
      const created = await api.createTrack({ title: "Midnight Walk", artist: "North Harbor" });

      const result = await api.deleteTrack(created.id);

      expect(result).toBeUndefined();
      expect(service.requests[1]?.method).toBe("DELETE");
      expect((await api.listTracks()).total).toBe(0);
    } finally {
      service.stop();
    }
  });

  test("setFavorite stores the state and returns the track", async () => {
    const service = startMockTracksService();
    try {
      const api = createTracksApi(new LocalApiClient({ port: service.port, token: MOCK_TOKEN }));
      const created = await api.createTrack({ title: "Midnight Walk", artist: "North Harbor" });

      const marked = await api.setFavorite(created.id, true);
      const cleared = await api.setFavorite(created.id, false);

      expect(marked.favorite).toBe(true);
      expect(cleared.favorite).toBe(false);
      const puts = service.requests.filter((request) => request.path.endsWith("/favorite"));
      expect(puts.map((request) => JSON.parse(request.body ?? "{}"))).toEqual([{ favorite: true }, { favorite: false }]);
    } finally {
      service.stop();
    }
  });

  test("an unknown ID surfaces the not-found problem", async () => {
    const service = startMockTracksService();
    try {
      const api = createTracksApi(new LocalApiClient({ port: service.port, token: MOCK_TOKEN }));
      const missing = "00000000-0000-4000-8000-00000000ffff";

      const error = await api.updateTrack(missing, { title: "X", artist: "Y" }).catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(LocalApiProblem);
      expect((error as LocalApiProblem).status).toBe(404);
      expect((error as LocalApiProblem).type).toBe("urn:robin:problem:not-found");
    } finally {
      service.stop();
    }
  });
});
