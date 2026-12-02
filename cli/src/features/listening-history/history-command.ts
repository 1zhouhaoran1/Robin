import type { ListeningHistoryApi } from "../../api/listening-history";
import type { CommandIo } from "../library/library-commands";

export const HISTORY_COMMAND = "  history record <track-id>              Record a listen and print it as JSON";

type ParsedHistoryCommand =
  | { readonly kind: "history-record"; readonly trackId: string }
  | { readonly kind: "usage-error"; readonly message: string };

export function parseHistoryCommand(args: readonly string[]): ParsedHistoryCommand {
  const [action, trackId, ...extra] = args;
  if (action === "record" && trackId !== undefined && extra.length === 0) {
    return { kind: "history-record", trackId };
  }
  return { kind: "usage-error", message: "Use history record <track-id> with an ID from track list." };
}

export async function runHistoryCommand(trackId: string, history: ListeningHistoryApi, io: CommandIo): Promise<number> {
  try {
    const event = await history.recordListen(trackId);
    io.stdout(`${JSON.stringify(event, null, 2)}\n`);
    return 0;
  } catch (error) {
    io.stderr(`robin: ${error instanceof Error ? error.message : String(error)}\n`);
    return 1;
  }
}
