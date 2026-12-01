/**
 * Robin CLI entry point.
 *
 * Running `robin` in an interactive terminal opens the TUI. Explicit command
 * mode keeps stdout for data and stderr for errors. Routing and the TUI arrive
 * with #8; this entry point only reports the version so that the Bun runtime
 * and the dependency install can be verified from a clean clone.
 */

const VERSION = "0.1.0";

const args = process.argv.slice(2);

if (args.includes("--version") || args.includes("-v")) {
  process.stdout.write(`robin ${VERSION}\n`);
  process.exit(0);
}

if (process.stdin.isTTY && process.stdout.isTTY) {
  process.stderr.write("The Robin TUI is not available in this build yet (#8).\n");
  process.exit(1);
}

process.stderr.write(`robin ${VERSION}\nUsage: robin --version\n`);
process.exit(2);
