import { setTimeout as delay } from "node:timers/promises";
import QRCode from "qrcode";
import { LocalApiClient, LocalApiProblem } from "../../api/client";
import { startLocalService } from "../../runtime/local-service";

type ProviderSession = {
  id: string;
  status: "waiting-for-scan" | "waiting-for-confirmation" | "authorized" | "expired" | "failed";
  qr?: { content: string; expiresAt: string };
  pollAfterMs?: number;
  failureCode?: string;
};

type PlaylistTracks = {
  items: unknown[];
  total: number;
  complete: boolean;
  warning?: { message: string } | null;
};

export const NETEASE_COMMANDS = [
  "  robin netease playlists",
  "  robin netease tracks <playlist-id>",
  "  robin netease logout",
].join("\n");

export async function runNetEase(args: readonly string[]): Promise<number> {
  const [action, playlistId] = args;
  const validAction = (action === "playlists" || action === "logout") && args.length === 1;
  const validTracks = action === "tracks" && args.length === 2 && /^[1-9][0-9]{0,19}$/.test(playlistId ?? "");
  if (!validAction && !validTracks) {
    process.stderr.write("Usage:\n" + NETEASE_COMMANDS + "\n");
    return 2;
  }

  const abort = new AbortController();
  try {
    const service = await startLocalService();
    const stop = () => abort.abort();
    process.once("SIGINT", stop);
    process.once("SIGTERM", stop);
    try {
      const api = new LocalApiClient({ port: service.port, token: service.token });
      const signal = AbortSignal.any([abort.signal, AbortSignal.timeout(300_000)]);
      if (action === "logout") {
        await api.request<void>({ method: "DELETE", path: "/provider-credentials/netease", signal });
        process.stderr.write("Cleared the saved NetEase Cloud Music sign-in.\n");
        return 0;
      }

      const id = await signIn(api, signal);
      try {
        const path = "/provider-sessions/" + encodeURIComponent(id) + "/playlists";
        if (action === "playlists") {
          const playlists = await api.request<{ items: unknown[] }>({ path, signal });
          process.stdout.write(JSON.stringify(playlists, null, 2) + "\n");
          return 0;
        }
        const tracks = await api.request<PlaylistTracks>({ path: path + "/" + playlistId + "/tracks", signal });
        process.stdout.write(JSON.stringify(tracks, null, 2) + "\n");
        if (!tracks.complete) {
          process.stderr.write((tracks.warning?.message ?? "The playlist read is incomplete.") + "\n");
          return 1;
        }
        return 0;
      } finally {
        await endSession(api, id);
      }
    } finally {
      process.off("SIGINT", stop);
      process.off("SIGTERM", stop);
      await service.stop();
    }
  } catch (error) {
    if (abort.signal.aborted) return 130;
    process.stderr.write(errorMessage(error) + "\n");
    return 1;
  }
}

async function signIn(api: LocalApiClient, signal: AbortSignal): Promise<string> {
  let session = await api.request<ProviderSession>({
    method: "POST", path: "/provider-sessions", body: { platform: "netease" }, signal,
  });
  const path = "/provider-sessions/" + encodeURIComponent(session.id);
  let shownQr: string | undefined;
  let shownStatus: string | undefined;
  try {
    for (;;) {
      if (session.status === "authorized") return session.id;
      if (session.status === "expired") throw new Error("The QR code expired. Run the command again for a new code.");
      if (session.status === "failed") {
        const message = session.failureCode === "credential-store-error"
          ? "Robin could not save the local sign-in."
          : "NetEase Cloud Music did not authorize the sign-in.";
        throw new Error(message);
      }
      if (!session.qr || !session.pollAfterMs) throw new Error("The service did not return a usable sign-in challenge.");
      if (!process.stderr.isTTY) throw new Error("Open a terminal to sign in to NetEase Cloud Music with a QR code.");
      if (session.qr.content !== shownQr) {
        process.stderr.write(renderTerminalQr(session.qr.content, process.stderr.columns, process.stderr.rows) + "\n");
        shownQr = session.qr.content;
      }
      if (session.status !== shownStatus) {
        const message = session.status === "waiting-for-confirmation"
          ? "Confirm the sign-in in the NetEase Cloud Music app."
          : "Scan the code with the NetEase Cloud Music app.";
        process.stderr.write(message + "\n");
        shownStatus = session.status;
      }
      await delay(session.pollAfterMs, undefined, { signal });
      session = await api.request<ProviderSession>({ path, signal });
    }
  } catch (error) {
    await endSession(api, session.id);
    throw error;
  }
}

async function endSession(api: LocalApiClient, id: string): Promise<void> {
  try {
    await api.request<void>({
      method: "DELETE",
      path: "/provider-sessions/" + encodeURIComponent(id),
      signal: AbortSignal.timeout(1_500),
    });
  } catch {
    // The child service will also discard its session on exit.
  }
}

export function renderTerminalQr(content: string, columns: number, rows: number): string {
  const qr = QRCode.create(content, { errorCorrectionLevel: "M" });
  const quietZone = 4;
  const width = qr.modules.size + 2 * quietZone;
  if (columns <= width || rows < Math.ceil(width / 2) + 2) {
    throw new Error("Resize the terminal to fit the sign-in code, then run the command again.");
  }

  const moduleAt = (row: number, column: number): boolean => {
    const y = row - quietZone;
    const x = column - quietZone;
    return x >= 0 && y >= 0 && x < qr.modules.size && y < qr.modules.size && Boolean(qr.modules.get(y, x));
  };
  const colors = [
    "\x1b[38;2;255;255;255;48;2;255;255;255m",
    "\x1b[38;2;255;255;255;48;2;0;0;0m",
    "\x1b[38;2;0;0;0;48;2;255;255;255m",
    "\x1b[38;2;0;0;0;48;2;0;0;0m",
  ];
  const output: string[] = [];
  for (let row = 0; row < width; row += 2) {
    let line = "";
    let previous = -1;
    for (let column = 0; column < width; column++) {
      const color = Number(moduleAt(row, column)) * 2 + Number(moduleAt(row + 1, column));
      if (color !== previous) line += colors[color];
      line += "▀";
      previous = color;
    }
    output.push(line + "\x1b[0m");
  }
  return output.join("\n");
}

function errorMessage(error: unknown): string {
  if (error instanceof LocalApiProblem) return error.detail;
  return error instanceof Error ? error.message : "The NetEase Cloud Music request failed.";
}
