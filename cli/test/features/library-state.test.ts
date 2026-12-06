import { describe, expect, test } from "bun:test";
import { LocalApiClient, LocalServiceUnavailableError } from "../../src/api/client";
import { createTracksApi, type TrackPage } from "../../src/api/tracks";
import { LibraryController, describeError } from "../../src/features/library/library-state";
import { MOCK_TOKEN, closedPort, startMockTracksService } from "../support/mock-tracks-service";

describe("LibraryController", () => {
  test("refresh loads the first page and the total", async () => {
    const service = startMockTracksService();
    try {
      const api = createTracksApi(new LocalApiClient({ port: service.port, token: MOCK_TOKEN }));
      await api.createTrack({ title: "Midnight Walk", artist: "North Harbor" });
      await api.createTrack({ title: "River Bend", artist: "The Lanterns" });
      let changes = 0;
      const controller = new LibraryController(api, () => { changes += 1; });

      await controller.refresh();

      expect(changes).toBeGreaterThan(0);
      expect(controller.snapshot.loading).toBe(false);
      expect(controller.snapshot.problem).toBeNull();
      expect(controller.snapshot.total).toBe(2);
      expect(controller.snapshot.tracks.map((track) => track.title)).toEqual(["River Bend", "Midnight Walk"]);
    } finally {
      service.stop();
    }
  });

  test("addTrack stores the track, posts a notice and refreshes the list", async () => {
    const service = startMockTracksService();
    try {
      const api = createTracksApi(new LocalApiClient({ port: service.port, token: MOCK_TOKEN }));
      const controller = new LibraryController(api);

      const result = await controller.addTrack({ title: "Midnight Walk", artist: "North Harbor" });

      expect(result.ok).toBe(true);
      expect(controller.snapshot.notice).toBe('Added "Midnight Walk" by North Harbor.');
      expect(controller.snapshot.total).toBe(1);
      expect(controller.snapshot.problem).toBeNull();
    } finally {
      service.stop();
    }
  });

  test("a slow, older refresh cannot overwrite the list after adding a track", async () => {
    const track = {
      id: "track-1",
      title: "Midnight Walk",
      artist: "North Harbor",
      favorite: false,
      createdAt: "2026-01-01T00:00:00Z",
    };
    const oldPage = Promise.withResolvers<TrackPage>();
    let nextPage = oldPage.promise;
    const controller = new LibraryController({
      createTrack: async () => track,
      listTracks: () => nextPage,
      getTrack: async () => track,
      updateTrack: async () => track,
      deleteTrack: async () => {},
      setFavorite: async () => track,
      previewMerge: async () => { throw new Error("Unexpected preview"); },
      confirmMerge: async () => { throw new Error("Unexpected merge"); },
    });
    const olderRefresh = controller.refresh();
    nextPage = Promise.resolve({ items: [track], total: 1, limit: 50, offset: 0 });
    await controller.addTrack({ title: track.title, artist: track.artist });

    oldPage.resolve({ items: [], total: 0, limit: 50, offset: 0 });
    await olderRefresh;
    expect(controller.snapshot.tracks).toEqual([track]);
    expect(controller.snapshot.total).toBe(1);
  });

  test("a field error from the service names the field to fix", async () => {
    const service = startMockTracksService();
    try {
      const api = createTracksApi(new LocalApiClient({ port: service.port, token: MOCK_TOKEN }));
      const controller = new LibraryController(api);

      const result = await controller.addTrack({ title: "   ", artist: "North Harbor" });

      expect(result.ok).toBe(false);
      expect(controller.snapshot.problem).toBe("title: Enter a non-blank title.");
      expect(controller.snapshot.notice).toBeNull();
    } finally {
      service.stop();
    }
  });

  test("an unavailable service produces a clear, actionable message", async () => {
    const api = createTracksApi(new LocalApiClient({ port: closedPort(), token: MOCK_TOKEN }));
    const controller = new LibraryController(api);

    await controller.refresh();
    expect(controller.snapshot.loading).toBe(false);
    expect(controller.snapshot.problem).toBe(
      "Robin's local service is not responding. It may have stopped; press r to retry or restart Robin.",
    );

    const result = await controller.addTrack({ title: "X", artist: "Y" });
    expect(result.ok).toBe(false);
    expect(controller.snapshot.problem).toContain("local service is not responding");
  });

  test("a problem without field errors shows its detail", async () => {
    const service = startMockTracksService();
    try {
      const api = createTracksApi(new LocalApiClient({ port: service.port, token: MOCK_TOKEN }));
      const controller = new LibraryController(api);
      service.nextStatus = 500;

      await controller.refresh();

      expect(controller.snapshot.problem).toBe("Robin could not complete the request.");
    } finally {
      service.stop();
    }
  });

  test("search applies the trimmed query, filters the list and refresh keeps it", async () => {
    const service = startMockTracksService();
    try {
      const api = createTracksApi(new LocalApiClient({ port: service.port, token: MOCK_TOKEN }));
      await api.createTrack({ title: "Midnight Walk", artist: "North Harbor" });
      await api.createTrack({ title: "River Bend", artist: "The Lanterns" });
      const controller = new LibraryController(api);

      await controller.search("  north  ");

      expect(controller.snapshot.query).toBe("north");
      expect(controller.snapshot.total).toBe(1);
      expect(controller.snapshot.tracks.map((track) => track.title)).toEqual(["Midnight Walk"]);

      await controller.refresh();
      expect(controller.snapshot.query).toBe("north");
      expect(controller.snapshot.total).toBe(1);

      await controller.search("");
      expect(controller.snapshot.query).toBe("");
      expect(controller.snapshot.total).toBe(2);
    } finally {
      service.stop();
    }
  });

  test("updateTrack saves the edit, posts a notice and refreshes", async () => {
    const service = startMockTracksService();
    try {
      const api = createTracksApi(new LocalApiClient({ port: service.port, token: MOCK_TOKEN }));
      const created = await api.createTrack({ title: "Midnight Walk", artist: "North Harbor" });
      const controller = new LibraryController(api);
      await controller.refresh();

      const result = await controller.updateTrack(created.id, { title: "Midnight Walk (Remaster)", artist: "North Harbor" });

      expect(result.ok).toBe(true);
      expect(controller.snapshot.notice).toBe('Saved "Midnight Walk (Remaster)" by North Harbor.');
      expect(controller.snapshot.tracks[0]?.title).toBe("Midnight Walk (Remaster)");
      expect(controller.snapshot.problem).toBeNull();
    } finally {
      service.stop();
    }
  });

  test("a rejected edit names the field and keeps the list", async () => {
    const service = startMockTracksService();
    try {
      const api = createTracksApi(new LocalApiClient({ port: service.port, token: MOCK_TOKEN }));
      const created = await api.createTrack({ title: "Midnight Walk", artist: "North Harbor" });
      const controller = new LibraryController(api);
      await controller.refresh();

      const result = await controller.updateTrack(created.id, { title: "   ", artist: "North Harbor" });

      expect(result.ok).toBe(false);
      expect(controller.snapshot.problem).toBe("title: Enter a non-blank title.");
      expect(controller.snapshot.tracks[0]?.title).toBe("Midnight Walk");
    } finally {
      service.stop();
    }
  });

  test("deleteTrack removes the track and reports its title", async () => {
    const service = startMockTracksService();
    try {
      const api = createTracksApi(new LocalApiClient({ port: service.port, token: MOCK_TOKEN }));
      const created = await api.createTrack({ title: "Midnight Walk", artist: "North Harbor" });
      const controller = new LibraryController(api);
      await controller.refresh();

      const result = await controller.deleteTrack(created.id);

      expect(result.ok).toBe(true);
      expect(controller.snapshot.notice).toBe('Deleted "Midnight Walk".');
      expect(controller.snapshot.total).toBe(0);
      expect(controller.snapshot.tracks).toEqual([]);
    } finally {
      service.stop();
    }
  });

  test("deleting an unknown track surfaces the not-found detail", async () => {
    const service = startMockTracksService();
    try {
      const api = createTracksApi(new LocalApiClient({ port: service.port, token: MOCK_TOKEN }));
      const controller = new LibraryController(api);

      const result = await controller.deleteTrack("00000000-0000-4000-8000-00000000ffff");

      expect(result.ok).toBe(false);
      expect(controller.snapshot.problem).toBe("No track exists with this ID.");
    } finally {
      service.stop();
    }
  });

  test("toggleFavorite flips the state and reports the direction", async () => {
    const service = startMockTracksService();
    try {
      const api = createTracksApi(new LocalApiClient({ port: service.port, token: MOCK_TOKEN }));
      const created = await api.createTrack({ title: "Midnight Walk", artist: "North Harbor" });
      const controller = new LibraryController(api);
      await controller.refresh();

      const marked = await controller.toggleFavorite(created);
      expect(marked.ok).toBe(true);
      expect(controller.snapshot.notice).toBe('Marked "Midnight Walk" as a favorite.');
      expect(controller.snapshot.tracks[0]?.favorite).toBe(true);

      const cleared = await controller.toggleFavorite(controller.snapshot.tracks[0]!);
      expect(cleared.ok).toBe(true);
      expect(controller.snapshot.notice).toBe('Removed "Midnight Walk" from favorites.');
      expect(controller.snapshot.tracks[0]?.favorite).toBe(false);
    } finally {
      service.stop();
    }
  });
});

describe("describeError", () => {
  test("maps each failure kind to a sentence", () => {
    expect(describeError(new LocalServiceUnavailableError("x"))).toContain("local service is not responding");
    expect(describeError(new Error("boom"))).toBe("Something went wrong: boom");
    expect(describeError("nope")).toBe("Something went wrong.");
  });
});
