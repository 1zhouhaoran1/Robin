import { describe, expect, test } from "bun:test";
import path from "node:path";
import { LocalServiceError, resolveServerJar, startLocalService } from "../../src/runtime/local-service";

const fakeService = path.join(import.meta.dir, "fake-service.ts");
const launch = (mode: string) => [process.execPath, fakeService, mode];

describe("startLocalService handshake", () => {
  test("writes a fresh token to stdin, ignores log lines and reads the ready port", async () => {
    const lines: string[] = [];
    const service = await startLocalService({ launchCommand: launch("ok"), log: (line) => lines.push(line) });

    expect(service.port).toBe(45678);
    expect(service.token).toMatch(/^[0-9a-f]{64}$/);
    expect(service.jar).toBeNull();
    expect(lines).toContain("received launch token");
    expect(lines).toContain("service: some log line the launcher must ignore");

    await service.stop();
    expect(await service.exited).toBe(0);
    expect(lines).toContain("stdin closed");
    expect(lines).toContain("service: log after readiness");
  }, 20_000);

  test("stop() lets the parent exit before the shutdown deadline", async () => {
    const launcher = new URL("../../src/runtime/local-service.ts", import.meta.url).href;
    const script = `
      import { startLocalService } from ${JSON.stringify(launcher)};
      const service = await startLocalService({
        launchCommand: ${JSON.stringify(launch("ok"))},
        stopTimeoutMs: 60_000,
        log: () => {},
      });
      await service.stop();
      console.log(await service.exited);
    `;
    const parent = Bun.spawn([process.execPath, "-e", script], {
      stdout: "pipe",
      stderr: "inherit",
      timeout: 25_000,
    });

    expect(await new Response(parent.stdout).text()).toBe("0\n");
    expect(await parent.exited).toBe(0);
  }, 30_000);

  test("every launch generates its own token", async () => {
    const first = await startLocalService({ launchCommand: launch("ok") });
    const second = await startLocalService({ launchCommand: launch("ok") });
    try {
      expect(first.token).not.toBe(second.token);
    } finally {
      await first.stop();
      await second.stop();
    }
  }, 20_000);

  test("a service that exits before it is ready fails with its exit code and stderr", async () => {
    const error = await startLocalService({ launchCommand: launch("exit") }).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(LocalServiceError);
    expect((error as LocalServiceError).message).toContain("exit code 3");
    expect((error as LocalServiceError).message).toContain("boom: synthetic failure");
  });

  test("a ready line without a usable port is rejected", async () => {
    const error = await startLocalService({ launchCommand: launch("bad-port") }).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(LocalServiceError);
    expect((error as LocalServiceError).message).toContain("invalid port");
  });

  test("a service that never becomes ready times out and is killed", async () => {
    const error = await startLocalService({ launchCommand: launch("silent"), readyTimeoutMs: 500 }).catch(
      (caught: unknown) => caught,
    );

    expect(error).toBeInstanceOf(LocalServiceError);
    expect((error as LocalServiceError).message).toContain("did not become ready within 500 ms");
  });

  test("stop() waits for a graceful exit and kills a service that ignores the closed stdin", async () => {
    const service = await startLocalService({ launchCommand: launch("linger"), stopTimeoutMs: 300 });
    expect(service.port).toBe(45679);

    const started = Date.now();
    await service.stop();
    // The lingering fake never exits on its own, so reaching the exit code proves the kill path ran.
    expect(Date.now() - started).toBeGreaterThanOrEqual(300);
    expect(await service.exited).toBeTypeOf("number");
  }, 20_000);

  test("a configured archive that does not exist is reported instead of silently ignored", () => {
    expect(() => resolveServerJar(path.join(import.meta.dir, "missing.jar"))).toThrow(LocalServiceError);
  });

  // Runs where the archive has not been built, for example in the client CI job.
  test.skipIf(resolveServerJar() !== null)("a missing archive gives build instructions", async () => {
    const error = await startLocalService().catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(LocalServiceError);
    expect((error as LocalServiceError).message).toContain("gradlew :server:bootJar");
  });
});
