import { describe, expect, test } from "bun:test";
import { LocalApiClient } from "../../src/api/client";
import { createTracksApi, type TracksApi } from "../../src/api/tracks";
import { parseCommand, runTrackCommand } from "../../src/features/library/library-commands";
import { MOCK_TOKEN, startMockTracksService } from "../support/mock-tracks-service";

describe("parseCommand", () => {
  test("parses track list with optional paging", () => {
    expect(parseCommand(["track", "list"])).toEqual({ kind: "track-list", limit: undefined, offset: undefined });
    expect(parseCommand(["track", "list", "--limit", "10", "--offset", "20"])).toEqual({ kind: "track-list", limit: 10, offset: 20 });
  });

  test("parses track add with a quoted title and artist", () => {
    expect(parseCommand(["track", "add", "Midnight Walk", "North Harbor"])).toEqual({
      kind: "track-add",
      title: "Midnight Walk",
      artist: "North Harbor",
    });
  });

  test("rejects unknown or incomplete commands with a hint", () => {
    expect(parseCommand([]).kind).toBe("usage-error");
    expect(parseCommand(["playlist", "list"]).kind).toBe("usage-error");
    expect(parseCommand(["track"]).kind).toBe("usage-error");
    expect(parseCommand(["track", "add", "Only Title"]).kind).toBe("usage-error");
    expect(parseCommand(["track", "add", "A", "B", "C"]).kind).toBe("usage-error");
    expect(parseCommand(["track", "list", "--limit", "abc"]).kind).toBe("usage-error");
  });
});

describe("runTrackCommand", () => {
  function captureIo() {
    const out: string[] = [];
    const err: string[] = [];
    return { out, err, io: { stdout: (text: string) => out.push(text), stderr: (text: string) => err.push(text) } };
  }

  test("track add prints the stored track as JSON and exits 0", async () => {
    const service = startMockTracksService();
    try {
      const api = createTracksApi(new LocalApiClient({ port: service.port, token: MOCK_TOKEN }));
      const { out, err, io } = captureIo();

      const code = await runTrackCommand({ kind: "track-add", title: "Midnight Walk", artist: "North Harbor" }, api, io);

      expect(code).toBe(0);
      expect(err).toEqual([]);
      const printed = JSON.parse(out.join(""));
      expect(printed.title).toBe("Midnight Walk");
      expect(printed.favorite).toBe(false);
    } finally {
      service.stop();
    }
  });

  test("track list prints the page as JSON", async () => {
    const service = startMockTracksService();
    try {
      const api = createTracksApi(new LocalApiClient({ port: service.port, token: MOCK_TOKEN }));
      await api.createTrack({ title: "River Bend", artist: "The Lanterns" });
      const { out, io } = captureIo();

      const code = await runTrackCommand({ kind: "track-list" }, api, io);

      expect(code).toBe(0);
      expect(JSON.parse(out.join(""))).toMatchObject({ total: 1, limit: 50, offset: 0 });
    } finally {
      service.stop();
    }
  });

  test("a rejected track is reported on stderr with exit code 1", async () => {
    const service = startMockTracksService();
    try {
      const api: TracksApi = createTracksApi(new LocalApiClient({ port: service.port, token: MOCK_TOKEN }));
      const { out, err, io } = captureIo();

      const code = await runTrackCommand({ kind: "track-add", title: "", artist: "North Harbor" }, api, io);

      expect(code).toBe(1);
      expect(out).toEqual([]);
      expect(err.join("")).toContain("title: Enter a non-blank title.");
    } finally {
      service.stop();
    }
  });
});
