/**
 * Robin CLI entry point.
 *
 * Running `robin` in an interactive terminal opens the TUI. Explicit command mode keeps
 * stdout for data and stderr for errors. Either way the CLI starts the local Kotlin
 * service for the launch and stops it on exit.
 */
import { LocalApiClient } from "./api/client";
import { createTracksApi } from "./api/tracks";
import { USAGE, parseCommand, runTrackCommand } from "./features/library/library-commands";
import { NETEASE_COMMANDS, runNetEase } from "./features/platform-sign-in/netease-command";
import { LocalServiceError, startLocalService, type LocalService } from "./runtime/local-service";
import { runTui } from "./tui/app";

const VERSION = "0.1.0";
const CLI_USAGE = USAGE + "\n" + NETEASE_COMMANDS;

async function main(args: readonly string[]): Promise<number> {
  const option = args[0];
  if (option === "--version" || option === "-v") {
    process.stdout.write(`robin ${VERSION}\n`);
    return 0;
  }
  if (option === "--help" || option === "-h") {
    process.stdout.write(`${CLI_USAGE}\n`);
    return 0;
  }

  if (option === "netease") return await runNetEase(args.slice(1));

  const interactive = args.length === 0 && process.stdin.isTTY === true && process.stdout.isTTY === true;
  const parsed = args.length === 0 ? null : parseCommand(args);
  if (parsed !== null && parsed.kind === "usage-error") {
    process.stderr.write(`robin: ${parsed.message}\n\n${CLI_USAGE}\n`);
    return 2;
  }
  const command = parsed;
  if (!interactive && command === null) {
    process.stderr.write(`${CLI_USAGE}\n`);
    return 2;
  }

  let service: LocalService;
  try {
    service = await startLocalService();
  } catch (error) {
    if (error instanceof LocalServiceError) {
      process.stderr.write(`robin: ${error.message}\n`);
      return 1;
    }
    throw error;
  }

  const api = createTracksApi(new LocalApiClient({ port: service.port, token: service.token }));
  try {
    if (interactive) {
      await runTui(api);
      return 0;
    }
    if (command === null) {
      process.stderr.write(`${CLI_USAGE}\n`);
      return 2;
    }
    return await runTrackCommand(command, api, {
      stdout: (text) => process.stdout.write(text),
      stderr: (text) => process.stderr.write(text),
    });
  } finally {
    await service.stop();
  }
}

try {
  process.exitCode = await main(process.argv.slice(2));
} catch (error) {
  process.stderr.write(`robin: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`);
  process.exitCode = 1;
}
