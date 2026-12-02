import { describe, expect, test } from "bun:test";
import { createTestRenderer } from "@opentui/core/testing";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { LocalApiClient, LocalApiProblem } from "../../src/api/client";
import { createTracksApi } from "../../src/api/tracks";
import { resolveServerJar, startLocalService } from "../../src/runtime/local-service";
import { mountLibraryApp } from "../../src/tui/app";
import { waitForLibrary } from "../support/wait-for-library";

/**
 * Launches the real Kotlin archive through the handshake, exactly as `robin` does.
 * Skipped when the archive has not been built; the CI e2e job builds it first.
 */

const jar = resolveServerJar();

describe.skipIf(jar === null)("local service, end to end", () => {
  test(
    "the CLI saves a track and the TUI shows it after restarting the service",
    async () => {
      const previousLibrary = process.env.ROBIN_LIBRARY_PATH;
      const directory = mkdtempSync(path.join(tmpdir(), "robin-e2e-"));
      process.env.ROBIN_LIBRARY_PATH = path.join(directory, "robin.db");
      try {
        const cli = path.join(import.meta.dir, "../../src/main.ts");
        const command = Bun.spawn([process.execPath, cli, "track", "add", "Midnight Walk", "--help"], {
          env: process.env,
          stdout: "pipe",
          stderr: "pipe",
          timeout: 45_000,
        });
        const [stdout, stderr, exitCode] = await Promise.all([
          new Response(command.stdout).text(),
          new Response(command.stderr).text(),
          command.exited,
        ]);
        if (exitCode !== 0) throw new Error(`track add exited with ${exitCode}: ${stderr}`);
        const created = JSON.parse(stdout);
        expect(created).toMatchObject({ title: "Midnight Walk", artist: "--help" });

        const service = await startLocalService();
        try {
          const setup = await createTestRenderer({ width: 80, height: 20 });
          const tracks = createTracksApi(new LocalApiClient({ port: service.port, token: service.token }));
          const app = mountLibraryApp(setup.renderer, tracks);
          try {
            await waitForLibrary(app.controller);
            await setup.flush();
            expect(app.controller.snapshot.tracks).toEqual([created]);
            expect(setup.captureCharFrame()).toContain("Midnight Walk");

            await service.stop();
            expect(await service.exited).toBe(0);
            await setup.mockInput.pressKey("r");
            await waitForLibrary(app.controller);
            await setup.flush();
            expect(setup.captureCharFrame()).toContain("Robin's local service is not responding.");
          } finally {
            app.destroy();
            await setup.dispose();
          }
        } finally {
          await service.stop();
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
    "edits, favorites, deletion and search persist across a service restart",
    async () => {
      const previousLibrary = process.env.ROBIN_LIBRARY_PATH;
      const directory = mkdtempSync(path.join(tmpdir(), "robin-manage-e2e-"));
      process.env.ROBIN_LIBRARY_PATH = path.join(directory, "robin.db");
      try {
        const first = await startLocalService();
        let keptId: string;
        let removedId: string;
        let createdAt: string;
        try {
          const api = createTracksApi(new LocalApiClient({ port: first.port, token: first.token }));
          const kept = await api.createTrack({ title: "Midnight Walk", artist: "North Harbor" });
          const removed = await api.createTrack({ title: "Removed Track", artist: "A" });
          keptId = kept.id;
          removedId = removed.id;
          createdAt = kept.createdAt;

          const updated = await api.updateTrack(keptId, { title: "Midnight Walk (Remaster)", artist: "North Harbor" });
          expect(updated.title).toBe("Midnight Walk (Remaster)");
          expect(updated.createdAt).toBe(createdAt);
          const marked = await api.setFavorite(keptId, true);
          expect(marked.favorite).toBe(true);
          await api.deleteTrack(removedId);
          expect((await api.listTracks()).total).toBe(1);
          expect((await api.listTracks({ q: "remaster" })).total).toBe(1);
        } finally {
          await first.stop();
        }
        expect(await first.exited).toBe(0);

        const second = await startLocalService();
        try {
          const api = createTracksApi(new LocalApiClient({ port: second.port, token: second.token }));
          const page = await api.listTracks();
          expect(page.total).toBe(1);
          expect(page.items[0]).toMatchObject({
            id: keptId,
            title: "Midnight Walk (Remaster)",
            artist: "North Harbor",
            favorite: true,
            createdAt,
          });
          expect((await api.listTracks({ q: "REMASTER" })).total).toBe(1);
          const missing = await api.getTrack(removedId).catch((caught: unknown) => caught);
          expect(missing).toBeInstanceOf(LocalApiProblem);
          expect((missing as LocalApiProblem).status).toBe(404);
        } finally {
          await second.stop();
        }
      } finally {
        if (previousLibrary === undefined) delete process.env.ROBIN_LIBRARY_PATH;
        else process.env.ROBIN_LIBRARY_PATH = previousLibrary;
        rmSync(directory, { recursive: true, force: true });
      }
    },
    120_000,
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

  test(
    "the NetEase logout command runs through the shared service handshake",
    async () => {
      const directory = mkdtempSync(path.join(tmpdir(), "robin-netease-e2e-"));
      try {
        const cli = path.join(import.meta.dir, "../../src/main.ts");
        const command = Bun.spawn([process.execPath, cli, "netease", "logout"], {
          env: {
            ...process.env,
            ROBIN_LIBRARY_PATH: path.join(directory, "robin.db"),
            ROBIN_DATA_DIR: directory,
          },
          stdout: "pipe",
          stderr: "pipe",
          timeout: 45_000,
        });
        const [stdout, stderr, exitCode] = await Promise.all([
          new Response(command.stdout).text(),
          new Response(command.stderr).text(),
          command.exited,
        ]);
        expect(exitCode).toBe(0);
        expect(stdout).toBe("");
        expect(stderr).toContain("Cleared the saved NetEase Cloud Music sign-in.");
      } finally {
        rmSync(directory, { recursive: true, force: true });
      }
    },
    60_000,
  );
});
