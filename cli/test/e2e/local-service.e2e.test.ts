import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { LocalApiClient, LocalApiProblem } from "../../src/api/client";
import { createTracksApi } from "../../src/api/tracks";
import { resolveServerJar, startLocalService } from "../../src/runtime/local-service";

/**
 * Launches the real Kotlin archive through the handshake, exactly as `robin` does.
 * Skipped when the archive has not been built; the CI e2e job builds it first.
 */

const jar = resolveServerJar();

describe.skipIf(jar === null)("local service, end to end", () => {
  test(
    "the CLI creates a track, restarts the service and lists the same track again",
    async () => {
      const previousLibrary = process.env.ROBIN_LIBRARY_PATH;
      const directory = mkdtempSync(path.join(tmpdir(), "robin-e2e-"));
      process.env.ROBIN_LIBRARY_PATH = path.join(directory, "robin.db");
      try {
        const first = await startLocalService();
        const created = await createTracksApi(new LocalApiClient({ port: first.port, token: first.token })).createTrack({
          title: "Midnight Walk",
          artist: "North Harbor",
        });
        await first.stop();
        expect(await first.exited).toBe(0);

        const second = await startLocalService();
        try {
          expect(second.token).not.toBe(first.token);
          const page = await createTracksApi(new LocalApiClient({ port: second.port, token: second.token })).listTracks();
          expect(page.total).toBe(1);
          expect(page.items[0]).toEqual(created);
        } finally {
          await second.stop();
        }
      } finally {
        if (previousLibrary === undefined) delete process.env.ROBIN_LIBRARY_PATH;
        else process.env.ROBIN_LIBRARY_PATH = previousLibrary;
        rmSync(directory, { recursive: true, force: true });
      }
    },
    90_000,
  );

  test(
    "a wrong token is rejected by the real service",
    async () => {
      const previousLibrary = process.env.ROBIN_LIBRARY_PATH;
      const directory = mkdtempSync(path.join(tmpdir(), "robin-e2e-"));
      process.env.ROBIN_LIBRARY_PATH = path.join(directory, "robin.db");
      try {
        const service = await startLocalService();
        try {
          const error = await createTracksApi(
            new LocalApiClient({ port: service.port, token: "not-the-launch-token" }),
          ).listTracks().catch((caught: unknown) => caught);

          expect(error).toBeInstanceOf(LocalApiProblem);
          expect((error as LocalApiProblem).status).toBe(401);
          expect((error as LocalApiProblem).type).toBe("urn:robin:problem:unauthorized");
        } finally {
          await service.stop();
        }
      } finally {
        if (previousLibrary === undefined) delete process.env.ROBIN_LIBRARY_PATH;
        else process.env.ROBIN_LIBRARY_PATH = previousLibrary;
        rmSync(directory, { recursive: true, force: true });
      }
    },
    60_000,
  );
});
