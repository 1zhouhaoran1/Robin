/**
 * Robin CLI entry point.
 *
 * Running `robin` in an interactive terminal opens the TUI. Explicit command mode keeps
 * stdout for data and stderr for errors. Either way the CLI starts the local Kotlin
 * service for the launch and stops it on exit.
 */
import { LocalApiClient } from "./api/client";
import { createListeningHistoryApi } from "./api/listening-history";
import { createPlaylistsApi } from "./api/playlists";
import { createProviderPlaylistsApi } from "./api/provider-playlists";
import { createProviderSignInApi } from "./api/provider-sign-in";
import { createTracksApi } from "./api/tracks";
import { TRACK_COMMANDS, parseCommand, runTrackCommand, type CommandIo } from "./features/library/library-commands";
import { HISTORY_COMMAND, parseHistoryCommand, runHistoryCommand } from "./features/listening-history/history-command";
import { providerUsage, runProviderCommand } from "./features/platform-sign-in/provider-command";
import { LocalServiceError, startLocalService, type LocalService } from "./runtime/local-service";
import { runTui } from "./tui/app";

const VERSION = "0.1.0";
const CLI_USAGE = `Usage: robin <command>

In the Windows package, use .\\robin.cmd for robin. From cli/ in a source
checkout, use pnpm start.

Commands:
${TRACK_COMMANDS}
${HISTORY_COMMAND}
${providerUsage("netease")}
${providerUsage("qq-music")}
${providerUsage("kugou")}

Provider commands sign in as needed. "playlists" lists account playlists,
"tracks" reads ordered playlist entries, and "logout" clears the saved sign-in.
JSON goes to stdout. QR prompts and errors go to stderr.

To import, run robin without arguments in an interactive terminal.
  4       Transfer        Choose a music platform.
  Enter   Sign in         Scan the QR code and confirm in the app if prompted.
  Enter   Read            Read the selected account playlist.
  Enter   Preview import  For an incomplete read, press p to preview or Enter to retry.
  i       Confirm import  Press Down or Tab to select Confirm import, then Enter to save.
  Enter   Retry           Retry a failed sign-in or incomplete read.`;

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

  if (option === "netease" || option === "qq-music" || option === "kugou") {
    return await runProviderCommand(option, args.slice(1));
  }

  const interactive = args.length === 0 && process.stdin.isTTY === true && process.stdout.isTTY === true;
  const command = option === "history" ? parseHistoryCommand(args.slice(1)) : args.length === 0 ? null : parseCommand(args);
  if (command?.kind === "usage-error") {
    process.stderr.write(`robin: ${command.message}\n\n${CLI_USAGE}\n`);
    return 2;
  }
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

  const client = new LocalApiClient({ port: service.port, token: service.token });
  const tracks = createTracksApi(client);
  const history = createListeningHistoryApi(client);
  try {
    if (interactive) {
      await runTui(tracks, history, createPlaylistsApi(client), createProviderSignInApi(client), createProviderPlaylistsApi(client));
      return 0;
    }
    if (command === null) {
      process.stderr.write(`${CLI_USAGE}\n`);
      return 2;
    }
    const io: CommandIo = {
      stdout: (text) => process.stdout.write(text),
      stderr: (text) => process.stderr.write(text),
    };
    if (command.kind === "history-record") return await runHistoryCommand(command.trackId, history, io);
    return await runTrackCommand(command, tracks, io);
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
