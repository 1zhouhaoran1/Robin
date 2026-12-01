import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import path from "node:path";

/**
 * Starts and stops the Kotlin service for the current launch, using the handshake from the
 * architecture:
 *
 * 1. Spawn `java -jar robin-server.jar --robin.handshake.enabled=true`.
 * 2. Write a freshly generated token to the child's stdin. The token never appears on a
 *    command line.
 * 3. Wait for `robin-ready <port>` on the child's stdout. Anything else the service prints
 *    there is log output and goes to this process's stderr.
 * 4. To stop, close stdin. The service releases the library and exits; if it does not within
 *    the stop timeout, it is killed.
 */

export const HANDSHAKE_FLAG = "--robin.handshake.enabled=true";
export const READY_PREFIX = "robin-ready ";

const DEFAULT_READY_TIMEOUT_MS = 60_000;
const DEFAULT_STOP_TIMEOUT_MS = 10_000;
const STDERR_TAIL_BYTES = 4_096;

export interface LocalService {
  readonly port: number;
  readonly token: string;
  /** The archive that was launched, or null when a custom launch command was used. */
  readonly jar: string | null;
  /** Resolves with the exit code once the child has ended. */
  readonly exited: Promise<number>;
  stop(): Promise<void>;
}

export interface StartLocalServiceOptions {
  /** Path to the built service archive; defaults to `ROBIN_SERVER_JAR` or `server/build/libs/robin-server.jar`. */
  readonly jar?: string;
  /** Java executable; defaults to `ROBIN_JAVA`, then `$JAVA_HOME/bin/java`, then `java` on PATH. */
  readonly java?: string;
  /** Replaces `java -jar <jar>`; used by tests to run a fake service that speaks the handshake. */
  readonly launchCommand?: readonly string[];
  readonly readyTimeoutMs?: number;
  readonly stopTimeoutMs?: number;
  /** Receives the service's stderr and any non-handshake stdout line. Defaults to this process's stderr. */
  readonly log?: (line: string) => void;
}

export class LocalServiceError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LocalServiceError";
  }
}

/**
 * Where the built service archive lives. An explicit path or `ROBIN_SERVER_JAR` must exist;
 * otherwise `server/build/libs/robin-server.jar` is used when it has been built, and null
 * means it has not.
 */
export function resolveServerJar(explicit?: string): string | null {
  const configured = explicit ?? (process.env.ROBIN_SERVER_JAR?.trim() || null);
  if (configured !== null) {
    if (!existsSync(configured)) {
      throw new LocalServiceError(`The configured Robin service archive does not exist: ${configured}`);
    }
    return path.resolve(configured);
  }
  const fallback = path.resolve(import.meta.dir, "..", "..", "..", "server", "build", "libs", "robin-server.jar");
  return existsSync(fallback) ? fallback : null;
}

export function resolveJava(explicit?: string): string {
  if (explicit) return explicit;
  const fromEnv = process.env.ROBIN_JAVA;
  if (fromEnv) return fromEnv;
  const home = process.env.JAVA_HOME;
  if (home) {
    const candidate = path.join(home, "bin", process.platform === "win32" ? "java.exe" : "java");
    if (existsSync(candidate)) return candidate;
  }
  return "java";
}

export async function startLocalService(options: StartLocalServiceOptions = {}): Promise<LocalService> {
  const launchCommand = options.launchCommand ?? null;
  const jar = launchCommand === null ? resolveServerJar(options.jar) : null;
  if (launchCommand === null && jar === null) {
    throw new LocalServiceError(
      "The Robin service archive was not found. Build it with `./gradlew :server:bootJar` or point ROBIN_SERVER_JAR at it.",
    );
  }
  const log = options.log ?? ((line: string) => process.stderr.write(`${line}\n`));
  const token = randomBytes(32).toString("hex");

  let child: ReturnType<typeof spawnService>;
  try {
    child = spawnService(launchCommand ?? [resolveJava(options.java), "-jar", jar as string]);
  } catch (error) {
    throw new LocalServiceError(`Could not start the local service: ${describe(error)}`);
  }

  let stderrTail = "";
  void pump(child.stderr, (text) => {
    stderrTail = (stderrTail + text).slice(-STDERR_TAIL_BYTES);
    log(text.trimEnd());
  });

  child.stdin.write(`${token}\n`);
  await child.stdin.flush();

  const exited = child.exited;
  let port: number;
  try {
    port = await waitForReady(child.stdout, exited, log, options.readyTimeoutMs ?? DEFAULT_READY_TIMEOUT_MS, () => stderrTail);
  } catch (error) {
    if (child.exitCode === null) child.kill();
    await exited;
    throw error;
  }

  return {
    port,
    token,
    jar,
    exited,
    async stop() {
      if (child.exitCode !== null || child.signalCode !== null) return;
      child.stdin.end();
      const timer = setTimeout(() => child.kill("SIGKILL"), options.stopTimeoutMs ?? DEFAULT_STOP_TIMEOUT_MS);
      try {
        await exited;
      } finally {
        clearTimeout(timer);
      }
    },
  };
}

/** Separate function so the pipe-based stream types are inferred for stdin, stdout and stderr. */
function spawnService(command: readonly string[]) {
  return Bun.spawn([...command, HANDSHAKE_FLAG, "--logging.level.root=WARN"], {
    stdin: "pipe",
    stdout: "pipe",
    stderr: "pipe",
    // Bun.spawn starts with an empty environment unless it is passed explicitly. The service
    // needs it for ROBIN_LIBRARY_PATH, TEMP and the Java toolchain.
    env: process.env,
  });
}

async function waitForReady(
  stdout: ReadableStream<Uint8Array>,
  exited: Promise<number>,
  log: (line: string) => void,
  timeoutMs: number,
  stderrTail: () => string,
): Promise<number> {
  return new Promise<number>((resolve, reject) => {
    let settled = false;
    const finish = (action: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      action();
    };
    const timer = setTimeout(
      () => finish(() => reject(new LocalServiceError(`The local service did not become ready within ${timeoutMs} ms.\n${stderrTail()}`.trimEnd()))),
      timeoutMs,
    );
    void exited.then((code) =>
      finish(() => reject(new LocalServiceError(`The local service exited before it was ready (exit code ${code}).\n${stderrTail()}`.trimEnd()))),
    );

    void (async () => {
      for await (const line of readLines(stdout)) {
        if (!settled && line.startsWith(READY_PREFIX)) {
          const port = line.slice(READY_PREFIX.length).trim();
          const value = Number(port);
          if (/^\d+$/.test(port) && value > 0 && value <= 65_535) {
            finish(() => resolve(value));
          } else {
            finish(() => reject(new LocalServiceError(`The local service reported an invalid port: "${line}".`)));
          }
          continue;
        }
        if (line.length > 0) log(`service: ${line}`);
      }
    })();
  });
}

async function* readLines(stream: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let newline = buffer.indexOf("\n");
      while (newline >= 0) {
        yield buffer.slice(0, newline).replace(/\r$/, "");
        buffer = buffer.slice(newline + 1);
        newline = buffer.indexOf("\n");
      }
    }
    buffer += decoder.decode();
    if (buffer.length > 0) yield buffer.replace(/\r$/, "");
  } finally {
    reader.releaseLock();
  }
}

async function pump(stream: ReadableStream<Uint8Array>, onText: (text: string) => void): Promise<void> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) return;
      onText(decoder.decode(value, { stream: true }));
    }
  } finally {
    reader.releaseLock();
  }
}

function describe(error: unknown): string {
  return error instanceof Error ? `${error.name}: ${error.message}` : String(error);
}
