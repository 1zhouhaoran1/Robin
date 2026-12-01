/**
 * A fake local service for exercising the launch handshake without the Kotlin archive.
 *
 *   bun fake-service.ts <mode> [--robin.handshake.enabled=true ...]
 *
 * Modes:
 *   ok         read the token line from stdin, print a log line and then the ready line,
 *              stay alive until stdin closes (the real behaviour)
 *   linger     like ok, but ignore the closed stdin; the launcher has to kill it
 *   exit       fail immediately with exit code 3 and a message on stderr
 *   bad-port   print a malformed ready line and exit
 *   silent     never answer; the launcher must time out
 */

const mode = process.argv[2] ?? "ok";

if (mode === "exit") {
  process.stderr.write("boom: synthetic failure\n");
  process.exit(3);
}
if (mode === "bad-port") {
  process.stdout.write("robin-ready 45678 extra\n");
  process.exit(0);
}
if (mode === "silent") {
  // Never answer; just stay alive and swallow whatever the launcher writes.
  process.stdin.resume();
  setInterval(() => undefined, 1_000);
} else {
  if (mode === "linger") setInterval(() => undefined, 1_000);
  let buffer = "";
  process.stdin.on("data", (chunk) => {
    buffer += chunk.toString();
    const newline = buffer.indexOf("\n");
    if (newline < 0) return;
    const token = buffer.slice(0, newline);
    buffer = buffer.slice(newline + 1);
    if (!/^[0-9a-f]{64}$/.test(token)) throw new Error("Expected a launch token on stdin.");
    process.stderr.write("received launch token\n");
    process.stdout.write("some log line the launcher must ignore\n");
    process.stdout.write(`robin-ready ${mode === "ok" ? "45678" : "45679"}\n`);
    process.stdout.write("log after readiness\n");
  });
  process.stdin.on("end", () => {
    process.stderr.write("stdin closed\n");
    if (mode !== "linger") process.exit(0);
  });
  process.stdin.resume();
}
