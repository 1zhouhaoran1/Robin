import { LocalApiClient, LocalApiProblem } from "../../api/client";
import { createProviderSignInApi, type ProviderSignInApi } from "../../api/provider-sign-in";
import { startLocalService } from "../../runtime/local-service";
import { endProviderSession, signInToProvider } from "./sign-in-flow";
import { renderTerminalQr } from "./terminal-qr";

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
      const signInApi = createProviderSignInApi(api);
      const signal = AbortSignal.any([abort.signal, AbortSignal.timeout(300_000)]);
      if (action === "logout") {
        await signInApi.clearSavedCredential("netease", signal);
        process.stderr.write("Cleared the saved NetEase Cloud Music sign-in.\n");
        return 0;
      }

      const id = await signIn(signInApi, signal);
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
        await endProviderSession(signInApi, id);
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

async function signIn(api: ProviderSignInApi, signal: AbortSignal): Promise<string> {
  let shownQr: string | undefined;
  let shownStatus: string | undefined;
  const result = await signInToProvider(api, "netease", {
    signal,
    onWaiting(session) {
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
    },
  });
  if (result.status === "authorized") return result.id;
  if (result.status === "expired") throw new Error("The QR code expired. Run the command again for a new code.");
  if (result.failureCode === "credential-store-error") throw new Error("Robin could not save the local sign-in.");
  throw new Error("NetEase Cloud Music did not authorize the sign-in.");
}

function errorMessage(error: unknown): string {
  if (error instanceof LocalApiProblem) return error.detail;
  return error instanceof Error ? error.message : "The NetEase Cloud Music request failed.";
}
