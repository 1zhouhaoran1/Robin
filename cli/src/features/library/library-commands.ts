import type { TracksApi } from "../../api/tracks";
import { LocalApiProblem } from "../../api/client";

export const USAGE = `Usage: robin <command>

Commands:
  track list [--limit N] [--offset N]     List saved tracks as JSON (newest first)
  track add <title> <artist>              Add a track and print it as JSON

Run robin without arguments in an interactive terminal to open the TUI.
Data goes to stdout; errors go to stderr with exit code 1.`;

export type ParsedCommand =
  | { readonly kind: "track-list"; readonly limit?: number; readonly offset?: number }
  | { readonly kind: "track-add"; readonly title: string; readonly artist: string };

export function parseCommand(args: readonly string[]): ParsedCommand | { readonly kind: "usage-error"; readonly message: string } {
  if (args[0] !== "track") return { kind: "usage-error", message: `Unknown command: ${args.join(" ") || "(none)"}` };
  const rest = args.slice(1);
  if (rest[0] === "list") {
    let limit: number | undefined;
    let offset: number | undefined;
    for (let index = 1; index < rest.length; index += 1) {
      const flag = rest[index];
      const value = rest[index + 1];
      if ((flag === "--limit" || flag === "--offset") && value !== undefined && /^\d+$/.test(value)) {
        if (flag === "--limit") limit = Number(value);
        else offset = Number(value);
        index += 1;
        continue;
      }
      return { kind: "usage-error", message: `Unexpected argument for track list: ${flag}` };
    }
    return { kind: "track-list", limit, offset };
  }
  if (rest[0] === "add") {
    const [title, artist, ...extra] = rest.slice(1);
    if (title === undefined || artist === undefined) {
      return { kind: "usage-error", message: "track add needs a title and an artist: robin track add <title> <artist>" };
    }
    if (extra.length > 0) {
      return { kind: "usage-error", message: `Unexpected argument for track add: ${extra[0]}. Quote the title or artist if it has spaces.` };
    }
    return { kind: "track-add", title, artist };
  }
  return { kind: "usage-error", message: `Unknown track command: ${rest[0] ?? "(none)"}. Use track list or track add.` };
}

export interface CommandIo {
  readonly stdout: (text: string) => void;
  readonly stderr: (text: string) => void;
}

/** Runs one explicit command. Returns the process exit code: 0 for data, 1 for failure. */
export async function runTrackCommand(
  command: ParsedCommand,
  api: TracksApi,
  io: CommandIo,
): Promise<number> {
  try {
    if (command.kind === "track-add") {
      const track = await api.createTrack({ title: command.title, artist: command.artist });
      io.stdout(`${JSON.stringify(track, null, 2)}\n`);
      return 0;
    }
    const page = await api.listTracks({ limit: command.limit, offset: command.offset });
    io.stdout(`${JSON.stringify(page, null, 2)}\n`);
    return 0;
  } catch (error) {
    io.stderr(`robin: ${describeCommandError(error)}\n`);
    return 1;
  }
}

function describeCommandError(error: unknown): string {
  if (error instanceof LocalApiProblem) {
    return error.errors.length > 0
      ? error.errors.map((entry) => `${entry.field}: ${entry.message}`).join("; ")
      : error.detail;
  }
  if (error instanceof Error) return error.message;
  return String(error);
}
